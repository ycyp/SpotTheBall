import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createId } from "@collection-mania/core";
import {
  createDexieRepositories,
  type DexieRepositories
} from "@collection-mania/database";
import {
  IndexedDbBlobStore,
  computeSha256,
  createMediaService,
  toUint8Array,
  type PhotoCompressor
} from "../src/index.js";

const FIXED_NOW = "2026-11-27T00:00:00.000Z";

async function setupEnv(): Promise<{
  repos: DexieRepositories;
  blobStore: IndexedDbBlobStore;
}> {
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

  return { repos, blobStore };
}

describe("MediaService integration with DexieRepositories & IndexedDbBlobStore", () => {
  it("saves a photo to separate BlobStore + Dexie media table with matching SHA-256 and relative storageKey", async () => {
    const { repos, blobStore } = await setupEnv();
    const mediaService = createMediaService({ repos, blobStore });
    const rawBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 10, 20, 30, 40]);

    const saved = await mediaService.savePhoto({
      data: rawBytes,
      mimeType: "image/jpeg",
      width: 1600,
      height: 1200,
      now: FIXED_NOW
    });

    expect(saved.kind).toBe("photo");
    expect(saved.storageKey).toBe(`${saved.id}.jpg`);
    expect(saved.sizeBytes).toBe(rawBytes.byteLength);
    expect(saved.sha256).toBe(await computeSha256(rawBytes));

    const fetched = await mediaService.getPhotoBlob(saved.id);
    expect(fetched).toBeDefined();
    expect(fetched?.media).toEqual(saved);
    expect(Array.from(await toUint8Array(fetched!.blob))).toEqual(
      Array.from(rawBytes)
    );

    expect(await mediaService.verifyIntegrity(saved.id)).toEqual({
      ok: true,
      mediaId: saved.id,
      storageKey: saved.storageKey,
      expectedSha256: saved.sha256,
      actualSha256: saved.sha256
    });

    // Tampered blob is detected by SHA-256 integrity check
    await blobStore.put(saved.storageKey, new Uint8Array([1, 2, 3]), "image/jpeg");
    const tampered = await mediaService.verifyIntegrity(saved.id);
    expect(tampered.ok).toBe(false);
    expect(tampered.reason).toBe("sha256_mismatch");

    // Missing blob is detected
    await blobStore.delete(saved.storageKey);
    const missing = await mediaService.verifyIntegrity(saved.id);
    expect(missing.ok).toBe(false);
    expect(missing.reason).toBe("blob_missing");

    await blobStore.close();
    await repos.close();
  });

  it("rejects video/other and absolute storageKey without writing to BlobStore or DB", async () => {
    const { repos, blobStore } = await setupEnv();
    const mediaService = createMediaService({ repos, blobStore });
    const bytes = new Uint8Array([1, 2, 3, 4]);

    await expect(
      mediaService.savePhoto({
        data: bytes,
        mimeType: "video/mp4",
        kind: "video"
      })
    ).rejects.toThrow(/photo/i);

    await expect(
      mediaService.savePhoto({
        data: bytes,
        mimeType: "application/octet-stream",
        kind: "other"
      })
    ).rejects.toThrow(/photo/i);

    await expect(
      mediaService.savePhoto({
        data: bytes,
        mimeType: "video/mp4"
      })
    ).rejects.toThrow(/Unsupported photo MIME/i);

    await expect(
      mediaService.savePhoto({
        data: bytes,
        mimeType: "image/jpeg",
        storageKey: "C:\\Users\\photo.jpg"
      })
    ).rejects.toThrow();

    expect(await blobStore.listKeys()).toEqual([]);
    expect(await repos.media.list()).toEqual([]);

    await blobStore.close();
    await repos.close();
  });

  it("runs pluggable PhotoCompressor and stores compressed bytes + recalculated SHA-256", async () => {
    const { repos, blobStore } = await setupEnv();
    const compressedBytes = new Uint8Array([0xff, 0xd8, 99, 88]);
    const stubCompressor: PhotoCompressor = {
      async compress() {
        return {
          blob: new Blob([compressedBytes], { type: "image/jpeg" }),
          mimeType: "image/jpeg",
          width: 1600,
          height: 900,
          exifStripped: true
        };
      }
    };

    const mediaService = createMediaService({
      repos,
      blobStore,
      compressor: stubCompressor
    });

    const saved = await mediaService.savePhoto({
      data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
      mimeType: "image/png"
    });

    expect(saved.mimeType).toBe("image/jpeg");
    expect(saved.storageKey).toBe(`${saved.id}.jpg`);
    expect(saved.width).toBe(1600);
    expect(saved.height).toBe(900);
    expect(saved.exifStripped).toBe(true);
    expect(saved.sizeBytes).toBe(compressedBytes.byteLength);
    expect(saved.sha256).toBe(await computeSha256(compressedBytes));

    await blobStore.close();
    await repos.close();
  });

  it("never deletes blob while referenced by entry_media, visit_media, or collection cover; deletes only at 0 refs", async () => {
    const { repos, blobStore } = await setupEnv();
    const mediaService = createMediaService({ repos, blobStore });

    const photo = await mediaService.savePhoto({
      data: new Uint8Array([0xff, 0xd8, 1, 2, 3]),
      mimeType: "image/jpeg",
      now: FIXED_NOW
    });

    const collection = await repos.collections.create({
      id: createId(),
      name: "日本職棒球場",
      collectionType: "curated",
      completionStatuses: ["visited", "collected"],
      visibility: "private",
      coverMediaId: photo.id,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });

    const entryA = await repos.entries.create({
      id: createId(),
      collectionId: collection.id,
      title: "東京巨蛋（清單A）",
      status: "not_visited",
      sortOrder: 0,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });

    const entryB = await repos.entries.create({
      id: createId(),
      collectionId: collection.id,
      title: "東京巨蛋（清單B）",
      status: "not_visited",
      sortOrder: 1,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });

    const visit = await repos.visits.create({
      id: createId(),
      entryId: entryA.id,
      visitedAt: FIXED_NOW,
      checkinMethod: "manual",
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });

    await repos.entryMedia.link({
      id: createId(),
      entryId: entryA.id,
      mediaId: photo.id,
      sortOrder: 0,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    await repos.entryMedia.link({
      id: createId(),
      entryId: entryB.id,
      mediaId: photo.id,
      sortOrder: 0,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    await repos.visitMedia.link({
      id: createId(),
      visitId: visit.id,
      mediaId: photo.id,
      sortOrder: 0,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });

    // Soft-delete entryA's link -> still 3 refs (entryB + visit + cover)
    await repos.entryMedia.softDeleteByEntry(entryA.id, FIXED_NOW);
    expect(await mediaService.deleteIfUnreferenced(photo.id)).toEqual({
      deleted: false,
      blobDeleted: false,
      remainingRefs: 3
    });
    expect(await blobStore.has(photo.storageKey)).toBe(true);

    // Soft-delete entryB's link -> still 2 refs (visit + cover)
    await repos.entryMedia.softDeleteByEntry(entryB.id, FIXED_NOW);
    expect(await mediaService.deleteIfUnreferenced(photo.id)).toEqual({
      deleted: false,
      blobDeleted: false,
      remainingRefs: 2
    });
    expect(await blobStore.has(photo.storageKey)).toBe(true);

    // Soft-delete visitMedia -> still 1 ref (collection cover)
    await repos.visitMedia.softDeleteByVisit(visit.id, FIXED_NOW);
    expect(await mediaService.deleteIfUnreferenced(photo.id)).toEqual({
      deleted: false,
      blobDeleted: false,
      remainingRefs: 1
    });
    expect(await blobStore.has(photo.storageKey)).toBe(true);

    // Clear collection cover -> 0 refs -> soft-deletes media row AND clears blob
    await repos.collections.update({
      ...collection,
      coverMediaId: undefined,
      updatedAt: "2026-11-27T01:00:00.000Z"
    });
    expect(await mediaService.deleteIfUnreferenced(photo.id)).toEqual({
      deleted: true,
      blobDeleted: true,
      remainingRefs: 0
    });
    expect(await repos.media.getById(photo.id)).toBeUndefined();
    expect(await blobStore.has(photo.storageKey)).toBe(false);

    await blobStore.close();
    await repos.close();
  });

  it("cleans up newly stored blob if database insert fails on duplicate storageKey", async () => {
    const { repos, blobStore } = await setupEnv();
    const mediaService = createMediaService({ repos, blobStore });
    const sharedKey = `${createId()}.jpg`;

    await mediaService.savePhoto({
      data: new Uint8Array([1, 2, 3]),
      mimeType: "image/jpeg",
      storageKey: sharedKey
    });

    // Attempting to save another media with a brand-new key isn't colliding,
    // while colliding on existing key must NOT delete the existing valid blob!
    await expect(
      mediaService.savePhoto({
        data: new Uint8Array([4, 5, 6]),
        mimeType: "image/jpeg",
        storageKey: sharedKey
      })
    ).rejects.toThrow(/storageKey/i);

    expect(await blobStore.has(sharedKey)).toBe(true);
    const preserved = await blobStore.get(sharedKey);
    expect(Array.from(await toUint8Array(preserved!))).toEqual([1, 2, 3]);

    await blobStore.close();
    await repos.close();
  });
});
