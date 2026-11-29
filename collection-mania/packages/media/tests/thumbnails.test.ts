import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { createId, storageKeySchema } from "@collection-mania/core";
import { createDexieRepositories } from "@collection-mania/database";
import {
  DEFAULT_THUMBNAIL_OPTIONS,
  IndexedDbBlobStore,
  buildThumbnailStorageKey,
  computeSha256,
  createMediaService,
  toUint8Array,
  type PhotoCompressor
} from "../src/index.js";

const FIXED_NOW = "2026-11-29T00:00:00.000Z";
const ORIGINAL_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 10, 20, 30, 40, 50, 60, 70, 80
]);
const THUMB_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xaa, 0xbb]);

async function setupEnv(thumbnailer?: PhotoCompressor) {
  const idb = new IDBFactory();
  const repos = createDexieRepositories({
    databaseName: `collectbox-${createId()}`,
    indexedDB: idb,
    IDBKeyRange
  });
  await repos.initialize();

  const blobStore = new IndexedDbBlobStore({
    databaseName: `collectbox-blobs-${createId()}`,
    indexedDB: idb
  });

  const mediaService = createMediaService({
    repos,
    blobStore,
    thumbnailer
  });

  return {
    repos,
    blobStore,
    mediaService,
    async cleanup() {
      await blobStore.close();
      await repos.close();
    }
  };
}

function makeStubThumbnailer(): {
  thumbnailer: PhotoCompressor;
  compressSpy: ReturnType<typeof vi.fn>;
} {
  const compressSpy = vi.fn(async () => ({
    blob: new Blob([THUMB_BYTES], { type: "image/jpeg" }),
    mimeType: "image/jpeg" as const,
    width: 400,
    height: 300,
    exifStripped: true
  }));

  return {
    thumbnailer: { compress: compressSpy },
    compressSpy
  };
}

describe("Phase 3 Original + Thumbnail management (@collection-mania/media)", () => {
  it("1. savePhoto stores both original key and relative thumbnails/ key while media.sha256 & sizeBytes describe only the original", async () => {
    const { thumbnailer, compressSpy } = makeStubThumbnailer();
    const env = await setupEnv(thumbnailer);

    try {
      const saved = await env.mediaService.savePhoto({
        data: ORIGINAL_BYTES,
        mimeType: "image/jpeg",
        width: 1600,
        height: 1200,
        now: FIXED_NOW
      });

      const expectedThumbKey = buildThumbnailStorageKey(saved.storageKey);
      expect(expectedThumbKey).toBe(`thumbnails/${saved.storageKey}`);
      expect(storageKeySchema.safeParse(expectedThumbKey).success).toBe(true);

      // Default thumbnail options (400px, JPEG 0.7) were passed to thumbnailer
      expect(compressSpy).toHaveBeenCalledTimes(1);
      expect(compressSpy).toHaveBeenCalledWith(
        expect.any(Blob),
        DEFAULT_THUMBNAIL_OPTIONS
      );

      // BlobStore contains BOTH original key and thumbnail key
      expect(await env.blobStore.has(saved.storageKey)).toBe(true);
      expect(await env.blobStore.has(expectedThumbKey)).toBe(true);

      // Media row strictly describes the authoritative original (no thumbnailPath column)
      expect(saved.sizeBytes).toBe(ORIGINAL_BYTES.byteLength);
      expect(saved.sha256).toBe(await computeSha256(ORIGINAL_BYTES));
      expect("thumbnailPath" in saved).toBe(false);
      expect("originalPath" in saved).toBe(false);
      expect("thumbnailStorageKey" in saved).toBe(false);

      // getPhotoBlob returns original; getThumbnailBlob returns cached thumbnail
      const original = await env.mediaService.getPhotoBlob(saved.id);
      const thumb = await env.mediaService.getThumbnailBlob(saved.id);
      expect(Array.from(await toUint8Array(original!.blob))).toEqual(
        Array.from(ORIGINAL_BYTES)
      );
      expect(thumb?.rebuilt).toBe(false);
      expect(thumb?.thumbnailKey).toBe(expectedThumbKey);
      expect(Array.from(await toUint8Array(thumb!.blob))).toEqual(
        Array.from(THUMB_BYTES)
      );
    } finally {
      await env.cleanup();
    }
  });

  it("2. rebuilds missing thumbnail from original on getThumbnailBlob (by mediaId or storageKey) without altering original bytes/sha256", async () => {
    const { thumbnailer, compressSpy } = makeStubThumbnailer();
    const env = await setupEnv(thumbnailer);

    try {
      const saved = await env.mediaService.savePhoto({
        data: ORIGINAL_BYTES,
        mimeType: "image/jpeg",
        now: FIXED_NOW
      });
      const thumbKey = buildThumbnailStorageKey(saved.storageKey);
      expect(compressSpy).toHaveBeenCalledTimes(1);

      // Delete thumbnail only -> original remains intact
      expect(await env.blobStore.delete(thumbKey)).toBe(true);
      expect(await env.blobStore.has(thumbKey)).toBe(false);

      // getThumbnailBlob rebuilds from original and writes back to BlobStore
      const rebuilt = await env.mediaService.getThumbnailBlob(saved.id);
      expect(rebuilt).toBeDefined();
      expect(rebuilt?.rebuilt).toBe(true);
      expect(compressSpy).toHaveBeenCalledTimes(2);
      expect(await env.blobStore.has(thumbKey)).toBe(true);
      expect(Array.from(await toUint8Array(rebuilt!.blob))).toEqual(
        Array.from(THUMB_BYTES)
      );

      // Subsequent lookup by storageKey hits cache (rebuilt: false)
      const cachedByKey = await env.mediaService.getThumbnailBlob(
        saved.storageKey
      );
      expect(cachedByKey?.rebuilt).toBe(false);
      expect(compressSpy).toHaveBeenCalledTimes(2);

      // Original bytes & sha256 remain completely unchanged
      const original = await env.mediaService.getPhotoBlob(saved.id);
      expect(original).toBeDefined();
      expect(Array.from(await toUint8Array(original!.blob))).toEqual(
        Array.from(ORIGINAL_BYTES)
      );
      expect(await computeSha256(original!.blob)).toBe(saved.sha256);
      expect((await env.mediaService.verifyIntegrity(saved.id)).ok).toBe(true);
    } finally {
      await env.cleanup();
    }
  });

  it("3. refuses to substitute thumbnail for missing original in BOTH getPhotoBlob and getThumbnailBlob", async () => {
    const { thumbnailer } = makeStubThumbnailer();
    const env = await setupEnv(thumbnailer);

    try {
      const saved = await env.mediaService.savePhoto({
        data: ORIGINAL_BYTES,
        mimeType: "image/jpeg",
        now: FIXED_NOW
      });
      const thumbKey = buildThumbnailStorageKey(saved.storageKey);

      // Remove authoritative original while leaving thumbnail behind in BlobStore
      expect(await env.blobStore.delete(saved.storageKey)).toBe(true);
      expect(await env.blobStore.has(saved.storageKey)).toBe(false);
      expect(await env.blobStore.has(thumbKey)).toBe(true);

      // Neither getPhotoBlob nor getThumbnailBlob may pass off thumbnail as original
      expect(await env.mediaService.getPhotoBlob(saved.id)).toBeUndefined();
      expect(await env.mediaService.getThumbnailBlob(saved.id)).toBeUndefined();
      expect(
        await env.mediaService.getThumbnailBlob(saved.storageKey)
      ).toBeUndefined();

      const integrity = await env.mediaService.verifyIntegrity(saved.id);
      expect(integrity.ok).toBe(false);
      expect(integrity.reason).toBe("blob_missing");
    } finally {
      await env.cleanup();
    }
  });

  it("4. keeps both original and thumbnail while referenced, and deletes BOTH when last reference is removed", async () => {
    const { thumbnailer } = makeStubThumbnailer();
    const env = await setupEnv(thumbnailer);

    try {
      const saved = await env.mediaService.savePhoto({
        data: ORIGINAL_BYTES,
        mimeType: "image/jpeg",
        now: FIXED_NOW
      });
      const thumbKey = buildThumbnailStorageKey(saved.storageKey);

      const col = await env.repos.collections.create({
        id: createId(),
        name: "縮圖清理測試",
        collectionType: "custom",
        completionStatuses: ["visited", "collected"],
        visibility: "private",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });
      const entry = await env.repos.entries.create({
        id: createId(),
        collectionId: col.id,
        title: "測試項目",
        status: "not_visited",
        sortOrder: 0,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });
      const link = await env.repos.entryMedia.link({
        id: createId(),
        entryId: entry.id,
        mediaId: saved.id,
        sortOrder: 0,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });

      // Still referenced -> neither original nor thumbnail deleted
      const blocked = await env.mediaService.deleteIfUnreferenced(saved.id);
      expect(blocked).toEqual({
        deleted: false,
        blobDeleted: false,
        remainingRefs: 1
      });
      expect(await env.blobStore.has(saved.storageKey)).toBe(true);
      expect(await env.blobStore.has(thumbKey)).toBe(true);

      // Remove last reference -> BOTH original and thumbnail are purged
      await env.repos.entryMedia.softDelete(link.id, FIXED_NOW);
      const purged = await env.mediaService.deleteIfUnreferenced(saved.id);
      expect(purged).toEqual({
        deleted: true,
        blobDeleted: true,
        remainingRefs: 0
      });
      expect(await env.blobStore.has(saved.storageKey)).toBe(false);
      expect(await env.blobStore.has(thumbKey)).toBe(false);
    } finally {
      await env.cleanup();
    }
  });

  it("5. rejects device absolute paths and invalid keys via storageKeySchema", async () => {
    const env = await setupEnv();
    try {
      const invalidKeys = [
        "C:\\Users\\ChengYen\\photo.jpg",
        "/var/mobile/Containers/Data/photo.jpg",
        "file:///tmp/photo.jpg",
        "../escape.jpg",
        "thumbnails/already-thumb.jpg"
      ];

      for (const bad of invalidKeys) {
        expect(() => buildThumbnailStorageKey(bad)).toThrow();
      }

      await expect(
        env.mediaService.getThumbnailBlob("/var/mobile/photo.jpg")
      ).rejects.toThrow();
      await expect(
        env.mediaService.getThumbnailBlob("C:\\photo.jpg")
      ).rejects.toThrow();
      await expect(
        env.mediaService.getThumbnailBlob("file:///photo.jpg")
      ).rejects.toThrow();
      await expect(
        env.mediaService.getThumbnailBlob("thumbnails/already-thumb.jpg")
      ).rejects.toThrow();
    } finally {
      await env.cleanup();
    }
  });
});
