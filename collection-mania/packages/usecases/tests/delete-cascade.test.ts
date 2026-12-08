import { describe, expect, it } from "vitest";
import type { Media } from "@collection-mania/core";
import { FIXED_NOW, SAMPLE_JPEG_BYTES, setupUseCasesEnv } from "./helpers.js";

const DELETED_AT = "2026-11-27T01:00:00.000Z";
const SECOND_DELETED_AT = "2026-11-27T02:00:00.000Z";
const MISSING_ID = "01900000-0000-7000-8000-000000000000";
const VISIT_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x05
]);
const OTHER_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x06
]);
const COVER_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x07
]);

type Env = Awaited<ReturnType<typeof setupUseCasesEnv>>;

/** Collection -> Entry (entry photo) -> two Visits (one with a visit photo). */
async function seedEntryWithVisitsAndPhotos(env: Env, name = "日本百名城") {
  const collection = await env.useCases.collections.createCollection({
    name,
    collectionType: "curated",
    now: FIXED_NOW
  });
  const entry = await env.useCases.entries.createEntry({
    collectionId: collection.id,
    title: "姬路城",
    status: "collected",
    now: FIXED_NOW
  });
  const entryPhoto = await env.useCases.media.attachPhotoToEntry(
    entry.id,
    { data: SAMPLE_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
    { now: FIXED_NOW }
  );
  const { visit: firstVisit } = await env.useCases.visits.markVisitedManual(
    entry.id,
    { visitedAt: "2026-04-01T02:00:00.000Z", now: FIXED_NOW }
  );
  const { visit: secondVisit } = await env.useCases.visits.markVisitedManual(
    entry.id,
    { visitedAt: "2026-09-01T02:00:00.000Z", now: FIXED_NOW }
  );
  const visitPhoto = await env.useCases.media.attachPhotoToVisit(
    secondVisit.id,
    { data: VISIT_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
    { now: FIXED_NOW }
  );
  return { collection, entry, entryPhoto, firstVisit, secondVisit, visitPhoto };
}

type Seed = Awaited<ReturnType<typeof seedEntryWithVisitsAndPhotos>>;

const thumbnailKey = (media: Media) => `thumbnails/${media.storageKey}`;

async function expectBlobs(env: Env, media: Media, present: boolean) {
  expect(await env.blobStore.has(media.storageKey)).toBe(present);
  expect(await env.blobStore.has(thumbnailKey(media))).toBe(present);
}

/** Reads tombstones with includeDeleted and checks every cascaded row carries deletedAt. */
async function expectCascadeTombstones(env: Env, seed: Seed, deletedAt: string) {
  const entry = await env.repos.entries.getById(seed.entry.id, {
    includeDeleted: true
  });
  expect(entry?.deletedAt).toBe(deletedAt);
  const visits = await env.repos.visits.listByEntry(seed.entry.id, {
    includeDeleted: true
  });
  expect(visits.map((v) => v.deletedAt)).toEqual([deletedAt, deletedAt]);
  const entryLink = await env.repos.entryMedia.getById(seed.entryPhoto.link.id, {
    includeDeleted: true
  });
  expect(entryLink?.deletedAt).toBe(deletedAt);
  const visitLink = await env.repos.visitMedia.getById(seed.visitPhoto.link.id, {
    includeDeleted: true
  });
  expect(visitLink?.deletedAt).toBe(deletedAt);
}

describe("EntryUseCases.deleteEntry cascade", () => {
  it("soft-deletes the entry, its visits and all photo links, and purges photos that lose their last reference", async () => {
    const env = await setupUseCasesEnv();
    try {
      const seed = await seedEntryWithVisitsAndPhotos(env);
      expect(await env.useCases.visits.listVisitTimeline()).toHaveLength(2);
      const progressBefore = await env.useCases.collections.getCollectionProgress(
        seed.collection.id
      );
      expect(progressBefore?.stats.totalActive).toBe(1);
      expect(progressBefore?.stats.completedCount).toBe(1);
      await expectBlobs(env, seed.entryPhoto.media, true);
      await expectBlobs(env, seed.visitPhoto.media, true);

      const result = await env.useCases.entries.deleteEntry(seed.entry.id, {
        deletedAt: DELETED_AT
      });
      expect(result).toEqual({
        deleted: true,
        softDeletedVisitCount: 2,
        mediaResults: {
          [seed.entryPhoto.media.id]: {
            deleted: true,
            blobDeleted: true,
            remainingRefs: 0
          },
          [seed.visitPhoto.media.id]: {
            deleted: true,
            blobDeleted: true,
            remainingRefs: 0
          }
        }
      });

      expect(await env.useCases.entries.getEntryDetail(seed.entry.id)).toBeUndefined();
      expect(await env.useCases.visits.listVisitsByEntry(seed.entry.id)).toEqual([]);
      expect(await env.useCases.visits.listVisitTimeline()).toEqual([]);
      await expectCascadeTombstones(env, seed, DELETED_AT);

      // Originals and thumbnails are both purged
      await expectBlobs(env, seed.entryPhoto.media, false);
      await expectBlobs(env, seed.visitPhoto.media, false);

      // Completion denominator drops the deleted entry
      const progress = await env.useCases.collections.getCollectionProgress(
        seed.collection.id
      );
      expect(progress?.stats).toMatchObject({
        totalActive: 0,
        eligibleCount: 0,
        completedCount: 0,
        rate: null
      });
    } finally {
      await env.cleanup();
    }
  });

  it("keepMedia soft-deletes links and visits but leaves media rows, originals and thumbnails", async () => {
    const env = await setupUseCasesEnv();
    try {
      const seed = await seedEntryWithVisitsAndPhotos(env);

      const result = await env.useCases.entries.deleteEntry(seed.entry.id, {
        keepMedia: true,
        deletedAt: DELETED_AT
      });
      expect(result).toEqual({
        deleted: true,
        softDeletedVisitCount: 2,
        mediaResults: {}
      });

      // Soft-deleted (tombstones remain), not hard-deleted
      await expectCascadeTombstones(env, seed, DELETED_AT);

      for (const media of [seed.entryPhoto.media, seed.visitPhoto.media]) {
        const row = await env.repos.media.getById(media.id);
        expect(row).toBeDefined();
        expect(row?.deletedAt).toBeUndefined();
        await expectBlobs(env, media, true);
      }
    } finally {
      await env.cleanup();
    }
  });

  it("returns deleted:false for a missing or already deleted entry without touching the original tombstones", async () => {
    const env = await setupUseCasesEnv();
    try {
      const seed = await seedEntryWithVisitsAndPhotos(env);
      const empty = { deleted: false, softDeletedVisitCount: 0, mediaResults: {} };

      expect(
        await env.useCases.entries.deleteEntry(MISSING_ID, { deletedAt: DELETED_AT })
      ).toEqual(empty);

      await env.useCases.entries.deleteEntry(seed.entry.id, { deletedAt: DELETED_AT });
      expect(
        await env.useCases.entries.deleteEntry(seed.entry.id, {
          deletedAt: SECOND_DELETED_AT
        })
      ).toEqual(empty);

      // Entry, visits and both photo links keep the first deletedAt
      await expectCascadeTombstones(env, seed, DELETED_AT);
      const tombstone = await env.repos.entries.getById(seed.entry.id, {
        includeDeleted: true
      });
      // Persisted status is never rewritten to "visited" by the cascade
      expect(tombstone?.status).toBe("collected");
    } finally {
      await env.cleanup();
    }
  });
});

describe("CollectionUseCases.deleteCollection cascade", () => {
  it("cascades to entries and visits, purges a cover-only photo plus entry and visit photos, and leaves other collections untouched", async () => {
    const env = await setupUseCasesEnv();
    try {
      const seed = await seedEntryWithVisitsAndPhotos(env);
      // A photo referenced ONLY by the collection cover: create it via a
      // scratch entry link, set it as cover, then detach the scratch link.
      const scratch = await env.useCases.media.attachPhotoToEntry(
        seed.entry.id,
        { data: COVER_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { now: FIXED_NOW }
      );
      await env.useCases.media.setCollectionCover(
        seed.collection.id,
        scratch.media.id,
        { now: FIXED_NOW }
      );
      const detached = await env.useCases.media.detachMediaFromEntry(
        scratch.link.id,
        { deletedAt: FIXED_NOW }
      );
      expect(detached.mediaResult?.remainingRefs).toBe(1);
      const coverMedia = scratch.media;
      await expectBlobs(env, coverMedia, true);

      const other = await seedEntryWithVisitsAndPhotos(env, "台灣職棒球場");
      const otherOnly = await env.useCases.media.attachPhotoToEntry(
        other.entry.id,
        { data: OTHER_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { now: FIXED_NOW }
      );

      const result = await env.useCases.collections.deleteCollection(
        seed.collection.id,
        { deletedAt: DELETED_AT }
      );
      expect(result.deleted).toBe(true);
      expect(result.softDeletedEntryCount).toBe(1);
      expect(result.softDeletedVisitCount).toBe(2);
      expect(Object.keys(result.mediaResults).sort()).toEqual(
        [coverMedia.id, seed.entryPhoto.media.id, seed.visitPhoto.media.id].sort()
      );
      for (const media of [coverMedia, seed.entryPhoto.media, seed.visitPhoto.media]) {
        expect(result.mediaResults[media.id]).toEqual({
          deleted: true,
          blobDeleted: true,
          remainingRefs: 0
        });
        await expectBlobs(env, media, false);
      }

      const collectionTombstone = await env.repos.collections.getById(
        seed.collection.id,
        { includeDeleted: true }
      );
      expect(collectionTombstone?.deletedAt).toBe(DELETED_AT);
      await expectCascadeTombstones(env, seed, DELETED_AT);

      expect(await env.useCases.collections.getCollection(seed.collection.id)).toBeUndefined();
      expect(await env.useCases.entries.getEntryDetail(seed.entry.id)).toBeUndefined();
      expect(
        (await env.useCases.collections.listCollections()).map((c) => c.id)
      ).toEqual([other.collection.id]);

      // The other collection keeps its entry, visits, entry photos and visit photo
      const otherDetail = await env.useCases.entries.getEntryDetail(other.entry.id);
      expect(otherDetail?.visits).toHaveLength(2);
      expect(otherDetail?.media.map((m) => m.media.id).sort()).toEqual(
        [other.entryPhoto.media.id, otherOnly.media.id].sort()
      );
      expect(
        otherDetail?.visitMediaByVisitId[other.secondVisit.id]?.map((item) => item.link.id)
      ).toEqual([other.visitPhoto.link.id]);
      for (const media of [other.entryPhoto.media, otherOnly.media, other.visitPhoto.media]) {
        await expectBlobs(env, media, true);
      }
      const timeline = await env.useCases.visits.listVisitTimeline();
      expect(timeline.map((item) => item.entry.id)).toEqual([
        other.entry.id,
        other.entry.id
      ]);
    } finally {
      await env.cleanup();
    }
  });

  it("returns deleted:false with zero counts for a missing collection", async () => {
    const env = await setupUseCasesEnv();
    try {
      expect(
        await env.useCases.collections.deleteCollection(MISSING_ID, {
          deletedAt: DELETED_AT
        })
      ).toEqual({
        deleted: false,
        softDeletedEntryCount: 0,
        softDeletedVisitCount: 0,
        mediaResults: {}
      });
    } finally {
      await env.cleanup();
    }
  });
});
