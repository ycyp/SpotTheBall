import { describe, expect, it } from "vitest";
import { FIXED_NOW, SAMPLE_JPEG_BYTES, setupUseCasesEnv } from "./helpers.js";

const VISITED_AT = "2026-11-20T03:00:00.000Z";
const LINKED_AT = "2026-11-27T01:00:00.000Z";
const DETACHED_AT = "2026-11-27T02:00:00.000Z";
const SECOND_DETACHED_AT = "2026-11-27T03:00:00.000Z";
const MISSING_ID = "01900000-0000-7000-8000-000000000000";
const SECOND_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x02
]);

type Env = Awaited<ReturnType<typeof setupUseCasesEnv>>;

async function createVisitedEntry(env: Env) {
  const collection = await env.useCases.collections.createCollection({
    name: "日本職棒球場",
    collectionType: "curated",
    visibility: "private",
    now: FIXED_NOW
  });
  const entry = await env.useCases.entries.createEntry({
    collectionId: collection.id,
    title: "阪神甲子園球場",
    status: "collected",
    now: FIXED_NOW
  });
  const { visit } = await env.useCases.visits.markVisitedManual(entry.id, {
    visitedAt: VISITED_AT,
    now: FIXED_NOW
  });
  return { collection, entry, visit };
}

describe("MediaUseCases visit photos", () => {
  it("attaches photos to a visit with sequential sortOrder and exposes them in getEntryDetail without touching entry.status", async () => {
    const env = await setupUseCasesEnv();
    try {
      const { entry, visit } = await createVisitedEntry(env);

      const first = await env.useCases.media.attachPhotoToVisit(
        visit.id,
        { data: SAMPLE_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { now: FIXED_NOW }
      );
      const second = await env.useCases.media.attachPhotoToVisit(
        visit.id,
        { data: SECOND_JPEG_BYTES, mimeType: "image/jpeg", now: LINKED_AT },
        { now: LINKED_AT }
      );

      expect(first.link).toMatchObject({
        visitId: visit.id,
        mediaId: first.media.id,
        sortOrder: 0,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });
      expect(second.link).toMatchObject({
        visitId: visit.id,
        mediaId: second.media.id,
        sortOrder: 1,
        createdAt: LINKED_AT
      });
      expect(first.media.kind).toBe("photo");
      expect(await env.blobStore.has(first.media.storageKey)).toBe(true);
      expect(await env.blobStore.has(second.media.storageKey)).toBe(true);

      const detail = await env.useCases.entries.getEntryDetail(entry.id);
      expect(detail?.entry.status).toBe("collected");
      expect(detail?.display.isVisited).toBe(true);
      // Visit photos belong to the visit, not to the entry album
      expect(detail?.media).toEqual([]);
      const visitItems = detail?.visitMediaByVisitId[visit.id] ?? [];
      expect(visitItems.map((item) => item.media.id).sort()).toEqual(
        [first.media.id, second.media.id].sort()
      );
    } finally {
      await env.cleanup();
    }
  });

  it("respects an explicit sortOrder option when attaching to a visit", async () => {
    const env = await setupUseCasesEnv();
    try {
      const { visit } = await createVisitedEntry(env);
      const result = await env.useCases.media.attachPhotoToVisit(
        visit.id,
        { data: SAMPLE_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { sortOrder: 7, now: FIXED_NOW }
      );
      expect(result.link.sortOrder).toBe(7);
    } finally {
      await env.cleanup();
    }
  });

  it("rejects attachPhotoToVisit for a missing visit and stores no media", async () => {
    const env = await setupUseCasesEnv();
    try {
      await expect(
        env.useCases.media.attachPhotoToVisit(MISSING_ID, {
          data: SAMPLE_JPEG_BYTES,
          mimeType: "image/jpeg",
          now: FIXED_NOW
        })
      ).rejects.toThrow(/Visit not found/);

      expect(await env.repos.media.list({ includeDeleted: true })).toEqual([]);
      expect(await env.repos.visitMedia.list({ includeDeleted: true })).toEqual(
        []
      );
      expect(await env.blobStore.listKeys()).toEqual([]);
    } finally {
      await env.cleanup();
    }
  });

  it("rejects linkExistingMediaToVisit for a missing visit or missing media without creating a link", async () => {
    const env = await setupUseCasesEnv();
    try {
      const { entry, visit } = await createVisitedEntry(env);
      const photo = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        { data: SAMPLE_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { now: FIXED_NOW }
      );

      await expect(
        env.useCases.media.linkExistingMediaToVisit(MISSING_ID, photo.media.id, {
          now: LINKED_AT
        })
      ).rejects.toThrow(/Visit not found/);
      await expect(
        env.useCases.media.linkExistingMediaToVisit(visit.id, MISSING_ID, {
          now: LINKED_AT
        })
      ).rejects.toThrow(/Media not found/);

      expect(await env.repos.visitMedia.list({ includeDeleted: true })).toEqual(
        []
      );
      // The existing entry photo is untouched and no extra media was written
      const allMedia = await env.repos.media.list({ includeDeleted: true });
      expect(allMedia.map((m) => m.id)).toEqual([photo.media.id]);
      expect(allMedia[0]?.deletedAt).toBeUndefined();
      expect(await env.blobStore.has(photo.media.storageKey)).toBe(true);
    } finally {
      await env.cleanup();
    }
  });

  it("keeps a photo shared by an entry and a visit until the last reference is detached", async () => {
    const env = await setupUseCasesEnv();
    try {
      const { entry, visit } = await createVisitedEntry(env);
      const photo = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        { data: SAMPLE_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { now: FIXED_NOW }
      );

      const visitLink = await env.useCases.media.linkExistingMediaToVisit(
        visit.id,
        photo.media.id,
        { now: LINKED_AT }
      );
      expect(visitLink).toMatchObject({
        visitId: visit.id,
        mediaId: photo.media.id,
        sortOrder: 0,
        createdAt: LINKED_AT,
        updatedAt: LINKED_AT
      });

      const fromEntry = await env.useCases.media.detachMediaFromEntry(
        photo.link.id,
        { deletedAt: DETACHED_AT }
      );
      expect(fromEntry).toEqual({
        detached: true,
        mediaResult: { deleted: false, blobDeleted: false, remainingRefs: 1 }
      });
      expect(await env.repos.media.getById(photo.media.id)).toBeDefined();
      expect(await env.blobStore.has(photo.media.storageKey)).toBe(true);

      const fromVisit = await env.useCases.media.detachMediaFromVisit(
        visitLink.id,
        { deletedAt: SECOND_DETACHED_AT }
      );
      expect(fromVisit).toEqual({
        detached: true,
        mediaResult: { deleted: true, blobDeleted: true, remainingRefs: 0 }
      });
      expect(await env.repos.media.getById(photo.media.id)).toBeUndefined();
      expect(await env.blobStore.has(photo.media.storageKey)).toBe(false);

      const deletedLink = await env.repos.visitMedia.getById(visitLink.id, {
        includeDeleted: true
      });
      expect(deletedLink?.deletedAt).toBe(SECOND_DETACHED_AT);
    } finally {
      await env.cleanup();
    }
  });

  it("detachMediaFromVisit with keepMedia soft-deletes only the link and leaves the media and blob", async () => {
    const env = await setupUseCasesEnv();
    try {
      const { entry, visit } = await createVisitedEntry(env);
      const attached = await env.useCases.media.attachPhotoToVisit(
        visit.id,
        { data: SAMPLE_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { now: FIXED_NOW }
      );

      const result = await env.useCases.media.detachMediaFromVisit(
        attached.link.id,
        { keepMedia: true, deletedAt: DETACHED_AT }
      );
      expect(result).toEqual({ detached: true });

      expect(await env.repos.visitMedia.getById(attached.link.id)).toBeUndefined();
      const deletedLink = await env.repos.visitMedia.getById(attached.link.id, {
        includeDeleted: true
      });
      expect(deletedLink?.deletedAt).toBe(DETACHED_AT);
      expect(await env.repos.media.getById(attached.media.id)).toBeDefined();
      expect(await env.blobStore.has(attached.media.storageKey)).toBe(true);

      const detail = await env.useCases.entries.getEntryDetail(entry.id);
      expect(detail?.visitMediaByVisitId[visit.id] ?? []).toEqual([]);
      expect(detail?.visits.map((v) => v.id)).toEqual([visit.id]);
      expect(detail?.entry.status).toBe("collected");
    } finally {
      await env.cleanup();
    }
  });

  it("returns detached:false for an unknown or already detached visit media link", async () => {
    const env = await setupUseCasesEnv();
    try {
      const { visit } = await createVisitedEntry(env);
      const attached = await env.useCases.media.attachPhotoToVisit(
        visit.id,
        { data: SAMPLE_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { now: FIXED_NOW }
      );

      expect(
        await env.useCases.media.detachMediaFromVisit(MISSING_ID, {
          deletedAt: DETACHED_AT
        })
      ).toEqual({ detached: false });

      const first = await env.useCases.media.detachMediaFromVisit(
        attached.link.id,
        { deletedAt: DETACHED_AT }
      );
      expect(first.detached).toBe(true);

      expect(
        await env.useCases.media.detachMediaFromVisit(attached.link.id, {
          deletedAt: SECOND_DETACHED_AT
        })
      ).toEqual({ detached: false });

      const link = await env.repos.visitMedia.getById(attached.link.id, {
        includeDeleted: true
      });
      expect(link?.deletedAt).toBe(DETACHED_AT);
    } finally {
      await env.cleanup();
    }
  });
});