import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createId } from "@collection-mania/core";
import { createSqliteRepositories } from "@collection-mania/database/sqlite";
import {
  buildThumbnailStorageKey,
  computeSha256,
  createMediaService,
  toUint8Array,
  type PhotoCompressor
} from "../src/index.js";
import { FileBlobStore } from "../src/file-blob-store.js";

const FIXED_NOW = "2026-11-29T00:00:00.000Z";
const ORIG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
const THUMB_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xaa, 0xbb]);

const stubThumbnailer: PhotoCompressor = {
  async compress() {
    return {
      blob: new Blob([THUMB_BYTES], { type: "image/jpeg" }),
      mimeType: "image/jpeg",
      width: 400,
      height: 300,
      exifStripped: true
    };
  }
};

describe("FileBlobStore (native filesystem BlobStore adapter)", () => {
  it("supports put/get/has/delete/listKeys/clear for relative keys and thumbnails/{original} keys", async () => {
    const dir = await mkdtemp(join(tmpdir(), "collectbox-file-blobs-"));
    const store = new FileBlobStore({ rootDir: dir });

    try {
      const originalKey = `${createId()}.jpg`;
      const thumbKey = buildThumbnailStorageKey(originalKey);

      expect(await store.has(originalKey)).toBe(false);
      expect(await store.get(originalKey)).toBeUndefined();

      await store.put(originalKey, ORIG_BYTES, "image/jpeg");
      await store.put(thumbKey, THUMB_BYTES, "image/jpeg");

      expect(await store.has(originalKey)).toBe(true);
      expect(await store.has(thumbKey)).toBe(true);
      expect(await store.listKeys()).toEqual([originalKey, thumbKey].sort());

      const loadedOrig = await store.get(originalKey);
      const loadedThumb = await store.get(thumbKey);
      expect(Array.from(await toUint8Array(loadedOrig!))).toEqual(
        Array.from(ORIG_BYTES)
      );
      expect(Array.from(await toUint8Array(loadedThumb!))).toEqual(
        Array.from(THUMB_BYTES)
      );

      expect(await store.delete(thumbKey)).toBe(true);
      expect(await store.delete(thumbKey)).toBe(false);
      expect(await store.has(thumbKey)).toBe(false);
      expect(await store.has(originalKey)).toBe(true);

      await store.clear();
      expect(await store.listKeys()).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects device absolute paths and path traversal via storageKeySchema", async () => {
    const dir = await mkdtemp(join(tmpdir(), "collectbox-file-blobs-"));
    const store = new FileBlobStore({ rootDir: dir });

    try {
      const invalidKeys = [
        "C:\\Users\\ChengYen\\photo.jpg",
        "/var/mobile/Containers/Data/photo.jpg",
        "file:///tmp/photo.jpg",
        "../escape.jpg",
        "nested/../escape.jpg"
      ];

      for (const badKey of invalidKeys) {
        await expect(store.put(badKey, ORIG_BYTES)).rejects.toThrow();
        await expect(store.get(badKey)).rejects.toThrow();
        await expect(store.has(badKey)).rejects.toThrow();
        await expect(store.delete(badKey)).rejects.toThrow();
      }
      expect(await store.listKeys()).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("integrates with MediaService + SqliteRepositories and purges BOTH original & thumbnail files when last ref is removed", async () => {
    const dir = await mkdtemp(join(tmpdir(), "collectbox-file-blobs-"));
    const repos = createSqliteRepositories({ filename: ":memory:" });
    const blobStore = new FileBlobStore({ rootDir: dir });

    try {
      await repos.initialize();
      const mediaService = createMediaService({
        repos,
        blobStore,
        thumbnailer: stubThumbnailer
      });

      const saved = await mediaService.savePhoto({
        data: ORIG_BYTES,
        mimeType: "image/jpeg",
        now: FIXED_NOW
      });
      const thumbKey = buildThumbnailStorageKey(saved.storageKey);

      expect(saved.sha256).toBe(await computeSha256(ORIG_BYTES));
      expect(await blobStore.has(saved.storageKey)).toBe(true);
      expect(await blobStore.has(thumbKey)).toBe(true);

      const col = await repos.collections.create({
        id: createId(),
        name: "FileBlobStore 清理測試",
        collectionType: "custom",
        completionStatuses: ["visited", "collected"],
        visibility: "private",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });
      const entry = await repos.entries.create({
        id: createId(),
        collectionId: col.id,
        title: "測試項",
        status: "not_visited",
        sortOrder: 0,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });
      const link = await repos.entryMedia.link({
        id: createId(),
        entryId: entry.id,
        mediaId: saved.id,
        sortOrder: 0,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });

      // Still referenced -> neither original nor thumbnail file deleted
      expect(await mediaService.deleteIfUnreferenced(saved.id)).toEqual({
        deleted: false,
        blobDeleted: false,
        remainingRefs: 1
      });
      expect(await blobStore.has(saved.storageKey)).toBe(true);
      expect(await blobStore.has(thumbKey)).toBe(true);

      // Remove last ref -> BOTH original and thumbnail files purged from disk
      await repos.entryMedia.softDelete(link.id, FIXED_NOW);
      expect(await mediaService.deleteIfUnreferenced(saved.id)).toEqual({
        deleted: true,
        blobDeleted: true,
        remainingRefs: 0
      });
      expect(await blobStore.has(saved.storageKey)).toBe(false);
      expect(await blobStore.has(thumbKey)).toBe(false);
    } finally {
      await repos.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
