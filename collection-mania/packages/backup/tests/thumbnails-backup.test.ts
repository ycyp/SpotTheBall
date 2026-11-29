import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { createId } from "@collection-mania/core";
import { createDexieRepositories } from "@collection-mania/database";
import {
  IndexedDbBlobStore,
  buildThumbnailStorageKey,
  computeSha256,
  createMediaService,
  toUint8Array,
  type PhotoCompressor
} from "@collection-mania/media";
import { createUseCases } from "@collection-mania/usecases";
import {
  BackupError,
  COLLECTBOX_CHECKSUMS_PATH,
  COLLECTBOX_MANIFEST_PATH,
  COLLECTBOX_ORIGINALS_PREFIX,
  COLLECTBOX_THUMBNAILS_PREFIX,
  createBackupService,
  inspectCollectbox,
  type ChecksumsFile
} from "../src/index.js";

const T0 = "2026-11-29T00:00:00.000Z";
const T1 = "2026-11-29T01:00:00.000Z";
const T2 = "2026-11-29T02:00:00.000Z";
const T3 = "2026-11-29T03:00:00.000Z";

// Distinct byte payloads so originals and thumbnails can NEVER be confused
const ORIGINAL_A_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08
]);
const THUMB_A_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0xa1, 0xa2, 0xa3
]);
const ORIGINAL_B_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16
]);
const THUMB_B_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0xb1, 0xb2, 0xb3
]);
const ORIGINAL_LOCAL_V2 = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x31, 0x32, 0x33, 0x34, 0x35
]);
const THUMB_LOCAL_V2 = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x41, 0x42
]);
const ORIGINAL_INCOMING_V2 = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56
]);
const THUMB_INCOMING_V2 = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x61, 0x62
]);
const REBUILT_THUMB_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x99, 0x88, 0x77
]);

const encoder = new TextEncoder();

function makeStubThumbnailer(thumbBytes: Uint8Array): PhotoCompressor {
  return {
    async compress() {
      const copy = new Uint8Array(thumbBytes.byteLength);
      copy.set(thumbBytes);
      return {
        blob: new Blob([copy], { type: "image/jpeg" }),
        mimeType: "image/jpeg",
        width: 400,
        height: 300,
        exifStripped: true
      };
    }
  };
}

async function createIsolatedStack(thumbBytes: Uint8Array = THUMB_A_BYTES) {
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
    thumbnailer: makeStubThumbnailer(thumbBytes)
  });
  const useCases = createUseCases({ repos, mediaService });
  const backupService = createBackupService({ repos, blobStore });

  return {
    repos,
    blobStore,
    mediaService,
    useCases,
    backupService,
    async cleanup() {
      await blobStore.close();
      await repos.close();
    }
  };
}

async function cloneStack(
  source: Awaited<ReturnType<typeof createIsolatedStack>>,
  thumbBytes: Uint8Array = THUMB_B_BYTES
) {
  const exported = await source.backupService.exportCollectbox({
    now: T0,
    recordHistory: false
  });
  const clone = await createIsolatedStack(thumbBytes);
  await clone.backupService.importCollectboxReplace(exported.bytes, {
    recordHistory: false
  });
  return clone;
}

async function mutateZip(
  archiveBytes: Uint8Array,
  mutator: (zip: JSZip) => Promise<void> | void,
  recomputeChecksums: boolean
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(archiveBytes);
  await mutator(zip);

  if (recomputeChecksums) {
    const files: Record<string, string> = {};
    const paths: string[] = [];
    zip.forEach((relativePath, file) => {
      if (!file.dir && relativePath !== COLLECTBOX_CHECKSUMS_PATH) {
        paths.push(relativePath);
      }
    });
    for (const path of paths.sort()) {
      const content = await zip.file(path)!.async("uint8array");
      files[path] = await computeSha256(content);
    }
    const checksums: ChecksumsFile = { algorithm: "sha256", files };
    zip.file(
      COLLECTBOX_CHECKSUMS_PATH,
      encoder.encode(`${JSON.stringify(checksums, null, 2)}\n`)
    );
  }

  return zip.generateAsync({ type: "uint8array" });
}

describe("Phase 3 Optional media/thumbnails/ in .collectbox (@collection-mania/backup)", () => {
  it("1. exports ZIP with media/thumbnails/{key}, checksums pass, manifest.includesThumbnails=true, and keeps originals/thumbnails strictly separate", async () => {
    const source = await createIsolatedStack(THUMB_A_BYTES);
    try {
      const col = await source.useCases.collections.createCollection({
        name: "縮圖備份清單",
        collectionType: "custom",
        now: T0
      });
      const entry = await source.useCases.entries.createEntry({
        collectionId: col.id,
        title: "東京巨蛋",
        now: T0
      });
      const photo = await source.useCases.media.attachPhotoToEntry(
        entry.id,
        { data: ORIGINAL_A_BYTES, mimeType: "image/jpeg", now: T0 },
        { now: T0 }
      );

      const exported = await source.backupService.exportCollectbox({
        now: T1,
        recordHistory: false
      });

      const originalZipPath = `${COLLECTBOX_ORIGINALS_PREFIX}${photo.media.storageKey}`;
      const thumbZipPath = `${COLLECTBOX_THUMBNAILS_PREFIX}${photo.media.storageKey}`;

      expect(exported.manifest.includesOriginals).toBe(true);
      expect(exported.manifest.includesThumbnails).toBe(true);
      expect(exported.checksums.files[originalZipPath]).toBe(
        await computeSha256(ORIGINAL_A_BYTES)
      );
      expect(exported.checksums.files[thumbZipPath]).toBe(
        await computeSha256(THUMB_A_BYTES)
      );

      const zip = await JSZip.loadAsync(exported.bytes);
      expect(zip.file(originalZipPath)).not.toBeNull();
      expect(zip.file(thumbZipPath)).not.toBeNull();
      expect(
        Array.from(await zip.file(originalZipPath)!.async("uint8array"))
      ).toEqual(Array.from(ORIGINAL_A_BYTES));
      expect(
        Array.from(await zip.file(thumbZipPath)!.async("uint8array"))
      ).toEqual(Array.from(THUMB_A_BYTES));

      // inspectCollectbox separates blobs (originals) and thumbnails cleanly
      const inspected = await inspectCollectbox(exported.bytes);
      expect(inspected.blobs.size).toBe(1);
      expect(inspected.thumbnails.size).toBe(1);
      expect(Array.from(inspected.blobs.get(photo.media.storageKey)!.bytes)).toEqual(
        Array.from(ORIGINAL_A_BYTES)
      );
      const extractedThumb = inspected.thumbnails.get(photo.media.storageKey)!;
      expect(extractedThumb.thumbnailKey).toBe(
        buildThumbnailStorageKey(photo.media.storageKey)
      );
      expect(Array.from(extractedThumb.bytes)).toEqual(Array.from(THUMB_A_BYTES));

      // Tampering thumbnail without updating checksums.json fails with CHECKSUM_MISMATCH
      const tamperedThumbZip = await mutateZip(
        exported.bytes,
        (z) => {
          z.file(thumbZipPath, new Uint8Array([0xff, 0xd8, 0xff, 0x00]));
        },
        false
      );
      await expect(inspectCollectbox(tamperedThumbZip)).rejects.toMatchObject({
        name: "BackupError",
        code: "CHECKSUM_MISMATCH"
      });

      // Deleting original while leaving media/thumbnails/{key} MUST fail (thumbnail never impersonates original)
      const thumbOnlyZip = await mutateZip(
        exported.bytes,
        (z) => {
          z.remove(originalZipPath);
        },
        true
      );
      try {
        await inspectCollectbox(thumbOnlyZip);
        expect.unreachable("Expected missing original to fail even when thumbnail exists");
      } catch (error) {
        expect(error).toBeInstanceOf(BackupError);
        const err = error as BackupError;
        expect(err.code).toBe("INTEGRITY_FAILED");
        expect(err.issues?.some((i) => i.code === "MISSING_MEDIA_BLOB")).toBe(
          true
        );
      }

      // Rejects device absolute path or traversal under media/thumbnails/
      const badThumbPathZip = await mutateZip(
        exported.bytes,
        (z) => {
          z.file(`${COLLECTBOX_THUMBNAILS_PREFIX}C:\\Users\\evil.jpg`, THUMB_A_BYTES);
        },
        true
      );
      await expect(inspectCollectbox(badThumbPathZip)).rejects.toMatchObject({
        name: "BackupError",
        code: "INVALID_STORAGE_KEY"
      });
    } finally {
      await source.cleanup();
    }
  });

  it("2. clearing thumbnails before export still succeeds with manifest.includesThumbnails=false while original remains exported", async () => {
    const source = await createIsolatedStack(THUMB_A_BYTES);
    try {
      const col = await source.useCases.collections.createCollection({
        name: "無縮圖匯出測試",
        collectionType: "custom",
        now: T0
      });
      const entry = await source.useCases.entries.createEntry({
        collectionId: col.id,
        title: "松江城",
        now: T0
      });
      const photo = await source.useCases.media.attachPhotoToEntry(
        entry.id,
        { data: ORIGINAL_A_BYTES, mimeType: "image/jpeg", now: T0 },
        { now: T0 }
      );

      // Delete thumbnail from BlobStore; original remains
      const thumbKey = buildThumbnailStorageKey(photo.media.storageKey);
      expect(await source.blobStore.delete(thumbKey)).toBe(true);
      expect(await source.blobStore.has(thumbKey)).toBe(false);

      const exported = await source.backupService.exportCollectbox({
        includesThumbnails: true,
        now: T1,
        recordHistory: false
      });

      expect(exported.manifest.includesOriginals).toBe(true);
      expect(exported.manifest.includesThumbnails).toBe(false);

      const zip = await JSZip.loadAsync(exported.bytes);
      expect(
        zip.file(`${COLLECTBOX_ORIGINALS_PREFIX}${photo.media.storageKey}`)
      ).not.toBeNull();
      expect(
        zip.file(`${COLLECTBOX_THUMBNAILS_PREFIX}${photo.media.storageKey}`)
      ).toBeNull();

      // Explicit includesThumbnails: false also skips thumbnails even when present
      await source.blobStore.put(thumbKey, THUMB_A_BYTES, "image/jpeg");
      const optedOut = await source.backupService.exportCollectbox({
        includesThumbnails: false,
        now: T2,
        recordHistory: false
      });
      expect(optedOut.manifest.includesThumbnails).toBe(false);
      const optedOutZip = await JSZip.loadAsync(optedOut.bytes);
      expect(
        optedOutZip.file(`${COLLECTBOX_THUMBNAILS_PREFIX}${photo.media.storageKey}`)
      ).toBeNull();
    } finally {
      await source.cleanup();
    }
  });

  it("3. full-replace restore brings back BOTH original and thumbnail; getPhotoBlob returns exact original sha256", async () => {
    const source = await createIsolatedStack(THUMB_A_BYTES);
    const target = await createIsolatedStack(REBUILT_THUMB_BYTES);
    try {
      const col = await source.useCases.collections.createCollection({
        name: "整份還原縮圖清單",
        collectionType: "custom",
        now: T0
      });
      const entry = await source.useCases.entries.createEntry({
        collectionId: col.id,
        title: "甲子園",
        now: T0
      });
      const photo = await source.useCases.media.attachPhotoToEntry(
        entry.id,
        { data: ORIGINAL_A_BYTES, mimeType: "image/jpeg", now: T0 },
        { now: T0 }
      );

      const exported = await source.backupService.exportCollectbox({
        now: T1,
        recordHistory: false
      });

      const restored = await target.backupService.importCollectboxReplace(
        exported.bytes,
        { now: T2, recordHistory: false }
      );

      expect(restored.restoredBlobCount).toBe(1);
      expect(restored.restoredThumbnailCount).toBe(1);
      expect(restored.integrity.ok).toBe(true);

      // getPhotoBlob returns authoritative original matching media.sha256
      const orig = await target.mediaService.getPhotoBlob(photo.media.id);
      expect(orig).toBeDefined();
      const origBytes = await toUint8Array(orig!.blob);
      expect(Array.from(origBytes)).toEqual(Array.from(ORIGINAL_A_BYTES));
      expect(await computeSha256(origBytes)).toBe(photo.media.sha256);
      expect((await target.mediaService.verifyIntegrity(photo.media.id)).ok).toBe(
        true
      );

      // getThumbnailBlob hits restored cached thumbnail (rebuilt: false) without calling rebuild
      const thumb = await target.mediaService.getThumbnailBlob(photo.media.id);
      expect(thumb).toBeDefined();
      expect(thumb?.rebuilt).toBe(false);
      expect(Array.from(await toUint8Array(thumb!.blob))).toEqual(
        Array.from(THUMB_A_BYTES)
      );
    } finally {
      await source.cleanup();
      await target.cleanup();
    }
  });

  it("4. legacy archive (no media/thumbnails/, includesThumbnails=false) succeeds cleanly in BOTH replace and merge", async () => {
    const source = await createIsolatedStack(THUMB_A_BYTES);
    const replaceTarget = await createIsolatedStack(REBUILT_THUMB_BYTES);
    try {
      const col = await source.useCases.collections.createCollection({
        name: "舊版備份清單",
        collectionType: "custom",
        now: T0
      });
      const entry = await source.useCases.entries.createEntry({
        collectionId: col.id,
        title: "舊版項目",
        now: T0
      });
      const photo = await source.useCases.media.attachPhotoToEntry(
        entry.id,
        { data: ORIGINAL_A_BYTES, mimeType: "image/jpeg", now: T0 },
        { now: T0 }
      );

      // Export legacy-shaped archive with no media/thumbnails/ and includesThumbnails: false
      const legacyArchive = await source.backupService.exportCollectbox({
        includesThumbnails: false,
        now: T1,
        recordHistory: false
      });
      expect(legacyArchive.manifest.includesThumbnails).toBe(false);

      // A. Replace path
      const replaced = await replaceTarget.backupService.importCollectboxReplace(
        legacyArchive.bytes,
        { now: T2, recordHistory: false }
      );
      expect(replaced.restoredBlobCount).toBe(1);
      expect(replaced.restoredThumbnailCount).toBe(0);
      expect(replaced.integrity.ok).toBe(true);
      expect(
        (await replaceTarget.mediaService.verifyIntegrity(photo.media.id)).ok
      ).toBe(true);
      // Thumbnail can be rebuilt on demand from restored original
      const rebuiltOnReplace = await replaceTarget.mediaService.getThumbnailBlob(
        photo.media.id
      );
      expect(rebuiltOnReplace?.rebuilt).toBe(true);
      expect(Array.from(await toUint8Array(rebuiltOnReplace!.blob))).toEqual(
        Array.from(REBUILT_THUMB_BYTES)
      );

      // B. Merge path (sync AppSettings singleton timestamps by cloning empty base first)
      const mergeBase = await createIsolatedStack(REBUILT_THUMB_BYTES);
      const mergeSource = await cloneStack(mergeBase, THUMB_A_BYTES);
      try {
        const mCol = await mergeSource.useCases.collections.createCollection({
          name: "舊版合併清單",
          collectionType: "custom",
          now: T1
        });
        const mEntry = await mergeSource.useCases.entries.createEntry({
          collectionId: mCol.id,
          title: "舊版合併項目",
          now: T1
        });
        const mPhoto = await mergeSource.useCases.media.attachPhotoToEntry(
          mEntry.id,
          { data: ORIGINAL_B_BYTES, mimeType: "image/jpeg", now: T1 },
          { now: T1 }
        );
        const legacyMergeZip = await mergeSource.backupService.exportCollectbox({
          includesThumbnails: false,
          now: T2,
          recordHistory: false
        });

        const merged = await mergeBase.backupService.importCollectboxMerge(
          legacyMergeZip.bytes,
          { now: T3, recordHistory: false }
        );
        expect(merged.writtenBlobCount).toBe(1);
        expect(merged.writtenThumbnailCount).toBe(0);
        expect(merged.integrity.ok).toBe(true);
        expect(
          (await mergeBase.mediaService.verifyIntegrity(mPhoto.media.id)).ok
        ).toBe(true);
      } finally {
        await mergeBase.cleanup();
        await mergeSource.cleanup();
      }
    } finally {
      await source.cleanup();
      await replaceTarget.cleanup();
    }
  });

  it("5. merge preserves local thumbnail on keep-local / local-chosen conflict, writes thumbnail for new UUID & incoming-chosen media, and never calls blobStore.clear", async () => {
    const base = await createIsolatedStack(THUMB_A_BYTES);
    const col = await base.useCases.collections.createCollection({
      name: "合併縮圖測試",
      collectionType: "custom",
      now: T0
    });
    const sharedEntry = await base.useCases.entries.createEntry({
      collectionId: col.id,
      title: "共用照片項目",
      now: T0
    });
    const sharedPhoto = await base.useCases.media.attachPhotoToEntry(
      sharedEntry.id,
      { data: ORIGINAL_A_BYTES, mimeType: "image/jpeg", now: T0 },
      { now: T0 }
    );

    const localKeep = await cloneStack(base, THUMB_LOCAL_V2);
    const localTakeIncoming = await cloneStack(base, THUMB_LOCAL_V2);
    const remote = await cloneStack(base, THUMB_B_BYTES);

    try {
      // Both local stacks edit sharedPhoto original & thumbnail to LOCAL_V2
      const localV2Sha = await computeSha256(ORIGINAL_LOCAL_V2);
      const sharedThumbKey = buildThumbnailStorageKey(
        sharedPhoto.media.storageKey
      );
      for (const stack of [localKeep, localTakeIncoming]) {
        await stack.blobStore.put(
          sharedPhoto.media.storageKey,
          ORIGINAL_LOCAL_V2,
          "image/jpeg"
        );
        await stack.blobStore.put(sharedThumbKey, THUMB_LOCAL_V2, "image/jpeg");
        await stack.repos.media.update({
          ...sharedPhoto.media,
          sizeBytes: ORIGINAL_LOCAL_V2.byteLength,
          sha256: localV2Sha,
          updatedAt: T1
        });
      }

      // Remote edits sharedPhoto to INCOMING_V2 + distinct thumbnail, AND adds a brand-new UUID photo
      const incomingV2Sha = await computeSha256(ORIGINAL_INCOMING_V2);
      await remote.blobStore.put(
        sharedPhoto.media.storageKey,
        ORIGINAL_INCOMING_V2,
        "image/jpeg"
      );
      await remote.blobStore.put(
        sharedThumbKey,
        THUMB_INCOMING_V2,
        "image/jpeg"
      );
      await remote.repos.media.update({
        ...sharedPhoto.media,
        sizeBytes: ORIGINAL_INCOMING_V2.byteLength,
        sha256: incomingV2Sha,
        updatedAt: T2
      });

      const newEntry = await remote.useCases.entries.createEntry({
        collectionId: col.id,
        title: "新增照片項目",
        now: T2
      });
      const newPhoto = await remote.useCases.media.attachPhotoToEntry(
        newEntry.id,
        { data: ORIGINAL_B_BYTES, mimeType: "image/jpeg", now: T2 },
        { now: T2 }
      );
      const newThumbKey = buildThumbnailStorageKey(newPhoto.media.storageKey);

      const exported = await remote.backupService.exportCollectbox({
        now: T3,
        recordHistory: false
      });
      expect(exported.manifest.includesThumbnails).toBe(true);

      // Unresolved conflict MUST NOT write newPhoto's original OR thumbnail (no partial apply)
      await expect(
        localKeep.backupService.importCollectboxMerge(exported.bytes)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "MERGE_CONFLICTS"
      });
      expect(await localKeep.blobStore.has(newPhoto.media.storageKey)).toBe(
        false
      );
      expect(await localKeep.blobStore.has(newThumbKey)).toBe(false);

      // Case A: Resolve sharedPhoto conflict as "local"
      // -> local shared original & local shared thumbnail MUST NOT be overwritten
      // -> newPhoto original & newPhoto thumbnail MUST be written
      const keepClearSpy = vi.spyOn(localKeep.blobStore, "clear");
      const mergedLocal = await localKeep.backupService.importCollectboxMerge(
        exported.bytes,
        {
          now: T3,
          recordHistory: false,
          resolutions: [
            { table: "media", id: sharedPhoto.media.id, choice: "local" }
          ]
        }
      );

      expect(keepClearSpy).not.toHaveBeenCalled();
      expect(mergedLocal.writtenBlobCount).toBe(1); // only newPhoto original
      expect(mergedLocal.writtenThumbnailCount).toBe(1); // only newPhoto thumbnail

      // Local shared original & thumbnail untouched
      expect(
        Array.from(
          await toUint8Array(
            (await localKeep.blobStore.get(sharedPhoto.media.storageKey))!
          )
        )
      ).toEqual(Array.from(ORIGINAL_LOCAL_V2));
      expect(
        Array.from(
          await toUint8Array((await localKeep.blobStore.get(sharedThumbKey))!)
        )
      ).toEqual(Array.from(THUMB_LOCAL_V2));

      // New UUID photo original & thumbnail written
      expect(
        Array.from(
          await toUint8Array(
            (await localKeep.blobStore.get(newPhoto.media.storageKey))!
          )
        )
      ).toEqual(Array.from(ORIGINAL_B_BYTES));
      expect(
        Array.from(
          await toUint8Array((await localKeep.blobStore.get(newThumbKey))!)
        )
      ).toEqual(Array.from(THUMB_B_BYTES));

      // Case B: Resolve sharedPhoto conflict as "incoming"
      // -> sharedPhoto original & thumbnail updated to incoming, newPhoto original & thumbnail written
      const incomingClearSpy = vi.spyOn(localTakeIncoming.blobStore, "clear");
      const mergedIncoming =
        await localTakeIncoming.backupService.importCollectboxMerge(
          exported.bytes,
          {
            now: T3,
            recordHistory: false,
            resolutions: [
              { table: "media", id: sharedPhoto.media.id, choice: "incoming" }
            ]
          }
        );

      expect(incomingClearSpy).not.toHaveBeenCalled();
      expect(mergedIncoming.writtenBlobCount).toBe(2);
      expect(mergedIncoming.writtenThumbnailCount).toBe(2);
      expect(
        Array.from(
          await toUint8Array(
            (await localTakeIncoming.blobStore.get(
              sharedPhoto.media.storageKey
            ))!
          )
        )
      ).toEqual(Array.from(ORIGINAL_INCOMING_V2));
      expect(
        Array.from(
          await toUint8Array(
            (await localTakeIncoming.blobStore.get(sharedThumbKey))!
          )
        )
      ).toEqual(Array.from(THUMB_INCOMING_V2));
    } finally {
      await base.cleanup();
      await localKeep.cleanup();
      await localTakeIncoming.cleanup();
      await remote.cleanup();
    }
  });

  it("6. still rejects archive with newer schemaVersion (even with valid thumbnails) without modifying local data", async () => {
    const env = await createIsolatedStack(THUMB_A_BYTES);
    try {
      const col = await env.useCases.collections.createCollection({
        name: "版本檢查清單",
        collectionType: "custom",
        now: T0
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: col.id,
        title: "項目",
        now: T0
      });
      const photo = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        { data: ORIGINAL_A_BYTES, mimeType: "image/jpeg", now: T0 },
        { now: T0 }
      );
      const exported = await env.backupService.exportCollectbox({
        now: T1,
        recordHistory: false
      });
      expect(exported.manifest.includesThumbnails).toBe(true);

      const newerSchemaArchive = await mutateZip(
        exported.bytes,
        async (zip) => {
          const manifest = JSON.parse(
            await zip.file(COLLECTBOX_MANIFEST_PATH)!.async("string")
          );
          manifest.schemaVersion = 2;
          zip.file(
            COLLECTBOX_MANIFEST_PATH,
            encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`)
          );
        },
        true
      );

      await expect(inspectCollectbox(newerSchemaArchive)).rejects.toMatchObject({
        name: "BackupError",
        code: "NEWER_SCHEMA_UNSUPPORTED"
      });
      await expect(
        env.backupService.importCollectboxReplace(newerSchemaArchive)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "NEWER_SCHEMA_UNSUPPORTED"
      });
      await expect(
        env.backupService.importCollectboxMerge(newerSchemaArchive)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "NEWER_SCHEMA_UNSUPPORTED"
      });

      expect(await env.repos.collections.getById(col.id)).toBeDefined();
      expect(
        await env.blobStore.has(buildThumbnailStorageKey(photo.media.storageKey))
      ).toBe(true);
    } finally {
      await env.cleanup();
    }
  });
});
