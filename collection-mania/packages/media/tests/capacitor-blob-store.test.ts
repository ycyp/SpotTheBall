import { describe, expect, it, vi } from "vitest";
import { createId } from "@collection-mania/core";
import { createSqliteRepositories } from "@collection-mania/database/sqlite";
import {
  buildThumbnailStorageKey,
  computeSha256,
  createMediaService,
  toUint8Array,
  type PhotoCompressor
} from "../src/index.js";
import {
  CapacitorFilesystemBlobStore,
  type CapacitorFilesystemPluginLike
} from "../src/capacitor-blob-store.js";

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

/**
 * In-memory fake `@capacitor/filesystem` plugin for unit tests (no native runtime / no node:fs).
 */
function createFakeCapacitorFilesystem() {
  const files = new Map<string, string>(); // normalized path -> base64 data

  const normalize = (p: string) => p.replace(/^\/+|\/+$/g, "");

  const fs: CapacitorFilesystemPluginLike = {
    writeFile: vi.fn(async ({ path, data }) => {
      const key = normalize(path);
      if (typeof data === "string") {
        files.set(key, data);
      } else {
        const bytes = await toUint8Array(data);
        files.set(key, Buffer.from(bytes).toString("base64"));
      }
      return { uri: `file:///sandbox/${key}` };
    }),
    readFile: vi.fn(async ({ path }) => {
      const key = normalize(path);
      const data = files.get(key);
      if (data === undefined) {
        throw new Error(`File does not exist: ${key}`);
      }
      return { data };
    }),
    stat: vi.fn(async ({ path }) => {
      const key = normalize(path);
      if (files.has(key)) {
        const data = files.get(key)!;
        return { type: "file", size: Buffer.from(data, "base64").byteLength };
      }
      const prefix = `${key}/`;
      for (const k of files.keys()) {
        if (k.startsWith(prefix)) {
          return { type: "directory", size: 0 };
        }
      }
      throw new Error(`File does not exist: ${key}`);
    }),
    deleteFile: vi.fn(async ({ path }) => {
      const key = normalize(path);
      if (!files.delete(key)) {
        throw new Error(`File does not exist: ${key}`);
      }
    }),
    readdir: vi.fn(async ({ path }) => {
      const base = normalize(path);
      const prefix = `${base}/`;
      const children = new Map<string, "file" | "directory">();
      let foundDir = false;

      for (const k of files.keys()) {
        if (k.startsWith(prefix)) {
          foundDir = true;
          const rest = k.slice(prefix.length);
          const slash = rest.indexOf("/");
          if (slash === -1) {
            children.set(rest, "file");
          } else {
            children.set(rest.slice(0, slash), "directory");
          }
        }
      }

      if (!foundDir) {
        throw new Error(`Directory does not exist: ${base}`);
      }

      return {
        files: [...children.entries()].map(([name, type]) => ({ name, type }))
      };
    }),
    rmdir: vi.fn(async ({ path }) => {
      const base = normalize(path);
      const prefix = `${base}/`;
      let removed = false;
      for (const k of [...files.keys()]) {
        if (k === base || k.startsWith(prefix)) {
          files.delete(k);
          removed = true;
        }
      }
      if (!removed) {
        throw new Error(`Directory does not exist: ${base}`);
      }
    })
  };

  return { fs, files };
}

describe("CapacitorFilesystemBlobStore (fake @capacitor/filesystem, no node:fs)", () => {
  it("supports put/get/has/delete/listKeys/clear for relative original and thumbnails/{key} paths", async () => {
    const { fs } = createFakeCapacitorFilesystem();
    const store = new CapacitorFilesystemBlobStore({ filesystem: fs });

    const origKey = `${createId()}.jpg`;
    const thumbKey = buildThumbnailStorageKey(origKey);

    expect(await store.has(origKey)).toBe(false);
    expect(await store.get(origKey)).toBeUndefined();

    await store.put(origKey, ORIG_BYTES, "image/jpeg");
    await store.put(thumbKey, THUMB_BYTES, "image/jpeg");

    expect(await store.has(origKey)).toBe(true);
    expect(await store.has(thumbKey)).toBe(true);
    expect(await store.listKeys()).toEqual([origKey, thumbKey].sort());

    expect(Array.from(await toUint8Array((await store.get(origKey))!))).toEqual(
      Array.from(ORIG_BYTES)
    );
    expect(
      Array.from(await toUint8Array((await store.get(thumbKey))!))
    ).toEqual(Array.from(THUMB_BYTES));

    expect(await store.delete(thumbKey)).toBe(true);
    expect(await store.delete(thumbKey)).toBe(false);
    expect(await store.has(thumbKey)).toBe(false);

    await store.clear();
    expect(await store.listKeys()).toEqual([]);
  });

  it("rejects device absolute paths and traversal via storageKeySchema without invoking Filesystem", async () => {
    const { fs } = createFakeCapacitorFilesystem();
    const store = new CapacitorFilesystemBlobStore({ filesystem: fs });

    for (const badKey of [
      "C:\\Users\\photo.jpg",
      "/var/mobile/Containers/photo.jpg",
      "file:///tmp/photo.jpg",
      "../escape.jpg"
    ]) {
      await expect(store.put(badKey, ORIG_BYTES)).rejects.toThrow();
      await expect(store.get(badKey)).rejects.toThrow();
      await expect(store.has(badKey)).rejects.toThrow();
      await expect(store.delete(badKey)).rejects.toThrow();
    }

    expect(fs.writeFile).not.toHaveBeenCalled();
    expect(fs.readFile).not.toHaveBeenCalled();
  });

  it("integrates with MediaService to purge both original and thumbnail when last reference is removed", async () => {
    const { fs } = createFakeCapacitorFilesystem();
    const repos = createSqliteRepositories({ filename: ":memory:" });
    const blobStore = new CapacitorFilesystemBlobStore({ filesystem: fs });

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

      expect(await mediaService.deleteIfUnreferenced(saved.id)).toEqual({
        deleted: true,
        blobDeleted: true,
        remainingRefs: 0
      });
      expect(await blobStore.has(saved.storageKey)).toBe(false);
      expect(await blobStore.has(thumbKey)).toBe(false);
    } finally {
      await repos.close();
    }
  });
});
