import { describe, expect, it } from "vitest";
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

      const visits = await env.repos.visits.listByEntry(seed.entry.id, {
        includeDeleted: true
      });
      expect(visits.map((v) => v.deletedAt)).toEqual([DELETED_AT, DELETED_AT]);
      const entryLink = await env.repos.entryMedia.getById(seed.entryPhoto.link.id, {
        includeDeleted: true
      });
      expect(entryLink?.deletedAt).toBe(DELETED_AT);
      const visitLink = await env.repos.visitMedia.getById(seed.visitPhoto.link.id, {
        includeDeleted: true
      });
      expect(visitLink?.deletedAt).toBe(DELETED_AT);

      expect(await env.blobStore.has(seed.entryPhoto.media.storageKey)).toBe(false);
      expect(await env.blobStore.has(seed.visitPhoto.media.storageKey)).toBe(false);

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

  it("keepMedia soft-deletes links and visits but leaves media rows and blobs", async () => {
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

      for (const media of [seed.entryPhoto.media, seed.visitPhoto.media]) {
        expect(await env.repos.media.getById(media.id)).toBeDefined();
        expect(await env.blobStore.has(media.storageKey)).toBe(true);
      }
      expect(await env.repos.entryMedia.getById(seed.entryPhoto.link.id)).toBeUndefined();
      expect(await env.repos.visitMedia.getById(seed.visitPhoto.link.id)).toBeUndefined();
    } finally {
      await env.cleanup();
    }
  });

  it("returns deleted:false for a missing or already deleted entry without touching the original tombstone", async () => {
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

      const tombstone = await env.repos.entries.getById(seed.entry.id, {
        includeDeleted: true
      });
      expect(tombstone?.deletedAt).toBe(DELETED_AT);
      // Persisted status is never rewritten to "visited" by the cascade
      expect(tombstone?.status).toBe("collected");
    } finally {
      await env.cleanup();
    }
  });
});

describe("CollectionUseCases.deleteCollection cascade", () => {
  it("cascades to entries and visits, purges the cover and visit photos, and leaves other collections untouched", async () => {
    const env = await setupUseCasesEnv();
    try {
      const seed = await seedEntryWithVisitsAndPhotos(env);
      await env.useCases.media.setCollectionCover(
        seed.collection.id,
        seed.entryPhoto.media.id,
        { now: FIXED_NOW }
      );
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
        [seed.entryPhoto.media.id, seed.visitPhoto.media.id].sort()
      );
      // Cover + entry link + visit link all gone -> both photos purged
      expect(result.mediaResults[seed.entryPhoto.media.id]).toEqual({
        deleted: true,
        blobDeleted: true,
        remainingRefs: 0
      });
      expect(result.mediaResults[seed.visitPhoto.media.id]).toEqual({
        deleted: true,
        blobDeleted: true,
        remainingRefs: 0
      });

      expect(await env.useCases.collections.getCollection(seed.collection.id)).toBeUndefined();
      expect(await env.useCases.entries.getEntryDetail(seed.entry.id)).toBeUndefined();
      expect(
        (await env.useCases.collections.listCollections()).map((c) => c.id)
      ).toEqual([other.collection.id]);

      const otherDetail = await env.useCases.entries.getEntryDetail(other.entry.id);
      expect(otherDetail?.visits).toHaveLength(2);
      expect(otherDetail?.media.map((m) => m.media.id).sort()).toEqual(
        [other.entryPhoto.media.id, otherOnly.media.id].sort()
      );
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