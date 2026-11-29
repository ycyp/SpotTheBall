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
  toUint8Array
} from "@collection-mania/media";
import { createUseCases } from "@collection-mania/usecases";
import {
  BackupError,
  COLLECTBOX_CHECKSUMS_PATH,
  COLLECTBOX_MANIFEST_PATH,
  createBackupService,
  type ChecksumsFile
} from "../src/index.js";

const T0 = "2026-11-27T00:00:00.000Z";
const T1 = "2026-11-27T01:00:00.000Z";
const T2 = "2026-11-27T02:00:00.000Z";
const T3 = "2026-11-27T03:00:00.000Z";

const LOCAL_PHOTO_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const INCOMING_PHOTO_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 9, 8, 7, 6, 5
]);
const SHARED_PHOTO_LOCAL_V2 = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0xaa, 0xbb, 0xcc
]);
const SHARED_PHOTO_INCOMING_V2 = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x11, 0x22, 0x33, 0x44
]);

const encoder = new TextEncoder();

async function createIsolatedStack() {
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

  const mediaService = createMediaService({ repos, blobStore });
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

/**
 * Clones source stack into a second isolated stack via Replace so both start
 * with identical base UUIDs and identical singleton AppSettings.
 */
async function cloneStack(source: Awaited<ReturnType<typeof createIsolatedStack>>) {
  const exported = await source.backupService.exportCollectbox({
    now: T0,
    recordHistory: false
  });
  const clone = await createIsolatedStack();
  await clone.backupService.importCollectboxReplace(exported.bytes, {
    recordHistory: false
  });
  return clone;
}

describe("Phase 3 Merge Import (importCollectboxMergePreview & importCollectboxMerge)", () => {
  it("1. merges incoming new UUIDs & photo blob while preserving local rows and local blobs (never calls blobStore.clear)", async () => {
    const local = await createIsolatedStack();
    const remote = await cloneStack(local);

    try {
      // Seed local-only collection, entry, and photo
      const localCol = await local.useCases.collections.createCollection({
        name: "本機清單",
        collectionType: "custom",
        now: T0
      });
      const localEntry = await local.useCases.entries.createEntry({
        collectionId: localCol.id,
        title: "本機松江城",
        now: T0
      });
      const localPhoto = await local.useCases.media.attachPhotoToEntry(
        localEntry.id,
        { data: LOCAL_PHOTO_BYTES, mimeType: "image/jpeg", now: T0 },
        { now: T0 }
      );

      // Seed remote-only collection, entry, visit, and photo
      const remoteCol = await remote.useCases.collections.createCollection({
        name: "備份清單",
        collectionType: "curated",
        now: T1
      });
      const remoteEntry = await remote.useCases.entries.createEntry({
        collectionId: remoteCol.id,
        title: "備份東京巨蛋",
        now: T1
      });
      const remoteVisit = await remote.useCases.visits.markVisitedManual(
        remoteEntry.id,
        { notes: "他機手動打卡", now: T1 }
      );
      const remotePhoto = await remote.useCases.media.attachPhotoToEntry(
        remoteEntry.id,
        { data: INCOMING_PHOTO_BYTES, mimeType: "image/jpeg", now: T1 },
        { now: T1 }
      );

      const exported = await remote.backupService.exportCollectbox({
        now: T2,
        recordHistory: false
      });

      const clearSpy = vi.spyOn(local.blobStore, "clear");
      const putSpy = vi.spyOn(local.blobStore, "put");

      // Preview must be read-only
      const preview = await local.backupService.importCollectboxMergePreview(
        exported.bytes
      );
      expect(preview.hasConflicts).toBe(false);
      expect(preview.conflicts).toEqual([]);
      expect(preview.merge.tables.collections.inserted).toHaveLength(1);
      expect(preview.merge.tables.collections.kept).toHaveLength(1);
      expect(await local.repos.collections.getById(remoteCol.id)).toBeUndefined();

      // Merge apply
      const merged = await local.backupService.importCollectboxMerge(
        exported.bytes,
        { fileName: exported.fileName, now: T3 }
      );

      expect(clearSpy).not.toHaveBeenCalled();
      // Only incoming photo original + thumbnail written; local photo original/thumbnail never overwritten
      expect(putSpy).toHaveBeenCalledTimes(2);
      expect(putSpy).toHaveBeenCalledWith(
        remotePhoto.media.storageKey,
        expect.any(Uint8Array),
        "image/jpeg"
      );
      expect(putSpy).toHaveBeenCalledWith(
        buildThumbnailStorageKey(remotePhoto.media.storageKey),
        expect.any(Uint8Array),
        "image/jpeg"
      );
      expect(putSpy).not.toHaveBeenCalledWith(
        localPhoto.media.storageKey,
        expect.anything(),
        expect.anything()
      );
      expect(putSpy).not.toHaveBeenCalledWith(
        buildThumbnailStorageKey(localPhoto.media.storageKey),
        expect.anything(),
        expect.anything()
      );

      expect(merged.writtenBlobCount).toBe(1);
      expect(merged.writtenThumbnailCount).toBe(1);
      expect(merged.integrity.ok).toBe(true);
      expect(merged.integrity.derivedVisitedByEntryId[remoteEntry.id]).toBe(true);
      expect(merged.integrity.derivedVisitedByEntryId[localEntry.id]).toBe(false);

      // Both local and remote collections/entries/visits/blobs exist in local
      expect(await local.repos.collections.getById(localCol.id)).toBeDefined();
      expect(await local.repos.collections.getById(remoteCol.id)).toBeDefined();
      expect(await local.repos.visits.getById(remoteVisit.visit.id)).toBeDefined();

      const localBlob = await local.blobStore.get(localPhoto.media.storageKey);
      const remoteBlob = await local.blobStore.get(remotePhoto.media.storageKey);
      expect(Array.from(await toUint8Array(localBlob!))).toEqual(
        Array.from(LOCAL_PHOTO_BYTES)
      );
      expect(Array.from(await toUint8Array(remoteBlob!))).toEqual(
        Array.from(INCOMING_PHOTO_BYTES)
      );
      expect(
        (await local.mediaService.verifyIntegrity(localPhoto.media.id)).ok
      ).toBe(true);
      expect(
        (await local.mediaService.verifyIntegrity(remotePhoto.media.id)).ok
      ).toBe(true);
    } finally {
      await local.cleanup();
      await remote.cleanup();
    }
  });

  it("2. same UUID canonical-equal -> local unchanged and keep-local media blob is NOT overwritten", async () => {
    const local = await createIsolatedStack();
    try {
      const col = await local.useCases.collections.createCollection({
        name: "相同清單",
        collectionType: "custom",
        now: T0
      });
      const entry = await local.useCases.entries.createEntry({
        collectionId: col.id,
        title: "相同項目",
        now: T0
      });
      const photo = await local.useCases.media.attachPhotoToEntry(
        entry.id,
        { data: LOCAL_PHOTO_BYTES, mimeType: "image/jpeg", now: T0 },
        { now: T0 }
      );

      const exported = await local.backupService.exportCollectbox({
        now: T1,
        recordHistory: false
      });

      const clearSpy = vi.spyOn(local.blobStore, "clear");
      const putSpy = vi.spyOn(local.blobStore, "put");

      const result = await local.backupService.importCollectboxMerge(
        exported.bytes,
        { now: T2, recordHistory: false }
      );

      expect(result.writtenBlobCount).toBe(0);
      expect(result.merge.summary.conflictCount).toBe(0);
      expect(result.merge.summary.insertedCount).toBe(0);
      expect(result.merge.summary.takenIncomingCount).toBe(0);
      expect(clearSpy).not.toHaveBeenCalled();
      expect(putSpy).not.toHaveBeenCalled();
      expect(await local.blobStore.has(photo.media.storageKey)).toBe(true);
    } finally {
      await local.cleanup();
    }
  });

  it("3. local untouched (updatedAt === createdAt), incoming newer -> take-incoming updates local row", async () => {
    const local = await createIsolatedStack();
    const col = await local.useCases.collections.createCollection({
      name: "日本百名城",
      collectionType: "curated",
      now: T0
    });
    const entry = await local.useCases.entries.createEntry({
      collectionId: col.id,
      title: "松江城",
      status: "not_visited",
      now: T0
    });

    const remote = await cloneStack(local);
    try {
      // Remote edits the entry at T1; local remains untouched (updatedAt === createdAt === T0)
      await remote.useCases.entries.updateEntry(entry.id, {
        title: "國寶松江城",
        status: "collected",
        now: T1
      });

      const exported = await remote.backupService.exportCollectbox({
        now: T2,
        recordHistory: false
      });

      const merged = await local.backupService.importCollectboxMerge(
        exported.bytes,
        { now: T3, recordHistory: false }
      );

      expect(merged.merge.tables.collectionEntries.takenIncoming).toHaveLength(1);
      expect(merged.merge.conflicts).toEqual([]);

      const updatedLocal = await local.repos.entries.getById(entry.id);
      expect(updatedLocal?.title).toBe("國寶松江城");
      expect(updatedLocal?.status).toBe("collected");
      expect(updatedLocal?.updatedAt).toBe(T1);
    } finally {
      await local.cleanup();
      await remote.cleanup();
    }
  });

  it("4. both sides edited -> throws MERGE_CONFLICTS with full conflict details and performs ZERO writes to DB or BlobStore", async () => {
    const local = await createIsolatedStack();
    const col = await local.useCases.collections.createCollection({
      name: "衝突測試清單",
      collectionType: "custom",
      now: T0
    });
    const entry = await local.useCases.entries.createEntry({
      collectionId: col.id,
      title: "原始標題",
      status: "not_visited",
      now: T0
    });
    const localPhoto = await local.useCases.media.attachPhotoToEntry(
      entry.id,
      { data: LOCAL_PHOTO_BYTES, mimeType: "image/jpeg", now: T0 },
      { now: T0 }
    );

    const remote = await cloneStack(local);
    try {
      // Local edits entry at T1
      await local.useCases.entries.updateEntry(entry.id, {
        title: "本機修改標題",
        status: "planned",
        now: T1
      });

      // Remote edits same entry at T2 AND also adds an unrelated new collection + photo
      await remote.useCases.entries.updateEntry(entry.id, {
        title: "備份修改標題",
        status: "collected",
        now: T2
      });
      const remoteExtraCol = await remote.useCases.collections.createCollection({
        name: "不應被部分寫入的清單",
        collectionType: "custom",
        now: T2
      });
      const remoteExtraEntry = await remote.useCases.entries.createEntry({
        collectionId: remoteExtraCol.id,
        title: "不應被寫入的項目",
        now: T2
      });
      const remoteExtraPhoto = await remote.useCases.media.attachPhotoToEntry(
        remoteExtraEntry.id,
        { data: INCOMING_PHOTO_BYTES, mimeType: "image/jpeg", now: T2 },
        { now: T2 }
      );

      const exported = await remote.backupService.exportCollectbox({
        now: T3,
        recordHistory: false
      });

      const snapshotBefore = await local.repos.exportSnapshot({
        includeDeleted: true
      });
      const replaceSpy = vi.spyOn(local.repos, "replaceAllData");
      const clearSpy = vi.spyOn(local.blobStore, "clear");
      const putSpy = vi.spyOn(local.blobStore, "put");

      try {
        await local.backupService.importCollectboxMerge(exported.bytes);
        expect.unreachable("Expected MERGE_CONFLICTS error");
      } catch (error) {
        expect(error).toBeInstanceOf(BackupError);
        const backupErr = error as BackupError;
        expect(backupErr.code).toBe("MERGE_CONFLICTS");
        expect(backupErr.conflicts).toBeDefined();
        expect(backupErr.conflicts).toHaveLength(1);
        expect(backupErr.conflicts?.[0]).toMatchObject({
          table: "collectionEntries",
          id: entry.id,
          reason: "both-edited"
        });
        expect(
          (backupErr.conflicts?.[0]?.local as unknown as { title: string })
            .title
        ).toBe("本機修改標題");
        expect(
          (backupErr.conflicts?.[0]?.incoming as unknown as { title: string })
            .title
        ).toBe("備份修改標題");
      }

      // Guaranteed ZERO writes to DB and BlobStore (no partial apply!)
      expect(replaceSpy).not.toHaveBeenCalled();
      expect(clearSpy).not.toHaveBeenCalled();
      expect(putSpy).not.toHaveBeenCalled();
      expect(await local.repos.exportSnapshot({ includeDeleted: true })).toEqual(
        snapshotBefore
      );
      expect(
        await local.repos.collections.getById(remoteExtraCol.id)
      ).toBeUndefined();
      expect(
        await local.blobStore.has(remoteExtraPhoto.media.storageKey)
      ).toBe(false);
      expect(await local.blobStore.has(localPhoto.media.storageKey)).toBe(true);
    } finally {
      await local.cleanup();
      await remote.cleanup();
    }
  });

  it("5. same media.id with different sha256 (both edited) -> rejects MERGE_CONFLICTS and local original photo sha256 is untouched", async () => {
    const local = await createIsolatedStack();
    const col = await local.useCases.collections.createCollection({
      name: "照片衝突測試",
      collectionType: "custom",
      now: T0
    });
    const entry = await local.useCases.entries.createEntry({
      collectionId: col.id,
      title: "共用照片ID項目",
      now: T0
    });
    const photo = await local.useCases.media.attachPhotoToEntry(
      entry.id,
      { data: LOCAL_PHOTO_BYTES, mimeType: "image/jpeg", now: T0 },
      { now: T0 }
    );

    const remote = await cloneStack(local);
    try {
      // Simulate both sides modifying the same media ID with different binary content & sha256
      const localV2Sha = await computeSha256(SHARED_PHOTO_LOCAL_V2);
      await local.blobStore.put(
        photo.media.storageKey,
        SHARED_PHOTO_LOCAL_V2,
        "image/jpeg"
      );
      await local.repos.media.update({
        ...photo.media,
        sizeBytes: SHARED_PHOTO_LOCAL_V2.byteLength,
        sha256: localV2Sha,
        updatedAt: T1
      });

      const remoteV2Sha = await computeSha256(SHARED_PHOTO_INCOMING_V2);
      await remote.blobStore.put(
        photo.media.storageKey,
        SHARED_PHOTO_INCOMING_V2,
        "image/jpeg"
      );
      await remote.repos.media.update({
        ...photo.media,
        sizeBytes: SHARED_PHOTO_INCOMING_V2.byteLength,
        sha256: remoteV2Sha,
        updatedAt: T2
      });

      const exported = await remote.backupService.exportCollectbox({
        now: T3,
        recordHistory: false
      });

      await expect(
        local.backupService.importCollectboxMerge(exported.bytes)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "MERGE_CONFLICTS"
      });

      // Verify local original photo bytes & sha256 were NOT overwritten
      const preservedBlob = await local.blobStore.get(photo.media.storageKey);
      expect(await computeSha256(preservedBlob!)).toBe(localV2Sha);
      expect((await local.repos.media.getById(photo.media.id))?.sha256).toBe(
        localV2Sha
      );
      expect(
        (await local.mediaService.verifyIntegrity(photo.media.id)).ok
      ).toBe(true);
    } finally {
      await local.cleanup();
      await remote.cleanup();
    }
  });

  it("6. merging collected Entry + incoming new Visit shows BOTH collected & visited and preserves entry.status='collected'", async () => {
    const local = await createIsolatedStack();
    const col = await local.useCases.collections.createCollection({
      name: "御城印收藏",
      collectionType: "curated",
      now: T0
    });
    const entry = await local.useCases.entries.createEntry({
      collectionId: col.id,
      title: "松本城",
      status: "collected",
      now: T0
    });

    const remote = await cloneStack(local);
    try {
      // Remote adds a manual visit to the collected entry
      const incomingVisit = await remote.useCases.visits.markVisitedManual(
        entry.id,
        { notes: "他機造訪松本城", now: T1 }
      );

      const exported = await remote.backupService.exportCollectbox({
        now: T2,
        recordHistory: false
      });

      const merged = await local.backupService.importCollectboxMerge(
        exported.bytes,
        { now: T3, recordHistory: false }
      );

      expect(merged.integrity.ok).toBe(true);
      expect(merged.integrity.derivedVisitedByEntryId[entry.id]).toBe(true);

      const detail = await local.useCases.entries.getEntryDetail(entry.id);
      expect(detail?.entry.status).toBe("collected");
      expect(detail?.visits).toHaveLength(1);
      expect(detail?.visits[0]?.id).toBe(incomingVisit.visit.id);
      expect(detail?.display.isCollected).toBe(true);
      expect(detail?.display.isVisited).toBe(true);
      expect(detail?.display.badges).toEqual(["collected", "visited"]);
    } finally {
      await local.cleanup();
      await remote.cleanup();
    }
  });

  it("8. rejects backup with newer schemaVersion in BOTH merge and replace paths without touching local data", async () => {
    const local = await createIsolatedStack();
    try {
      const col = await local.useCases.collections.createCollection({
        name: "本機保留清單",
        collectionType: "custom",
        now: T0
      });
      const exported = await local.backupService.exportCollectbox({
        now: T1,
        recordHistory: false
      });

      // Bump manifest.schemaVersion to 2 and re-sign checksums.json
      const zip = await JSZip.loadAsync(exported.bytes);
      const manifest = JSON.parse(
        await zip.file(COLLECTBOX_MANIFEST_PATH)!.async("string")
      );
      manifest.schemaVersion = 2;
      zip.file(
        COLLECTBOX_MANIFEST_PATH,
        encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`)
      );

      const files: Record<string, string> = {};
      const paths: string[] = [];
      zip.forEach((rel, f) => {
        if (!f.dir && rel !== COLLECTBOX_CHECKSUMS_PATH) paths.push(rel);
      });
      for (const p of paths.sort()) {
        files[p] = await computeSha256(await zip.file(p)!.async("uint8array"));
      }
      const checksums: ChecksumsFile = { algorithm: "sha256", files };
      zip.file(
        COLLECTBOX_CHECKSUMS_PATH,
        encoder.encode(`${JSON.stringify(checksums, null, 2)}\n`)
      );
      const newerBytes = await zip.generateAsync({ type: "uint8array" });

      await expect(
        local.backupService.importCollectboxMergePreview(newerBytes)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "NEWER_SCHEMA_UNSUPPORTED"
      });

      await expect(
        local.backupService.importCollectboxMerge(newerBytes)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "NEWER_SCHEMA_UNSUPPORTED"
      });

      await expect(
        local.backupService.importCollectboxReplace(newerBytes)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "NEWER_SCHEMA_UNSUPPORTED"
      });

      expect(await local.repos.collections.getById(col.id)).toBeDefined();
    } finally {
      await local.cleanup();
    }
  });

  it("9. applies explicit resolutions (one local, one incoming) and rejects partial resolutions with zero writes", async () => {
    const local = await createIsolatedStack();
    const col = await local.useCases.collections.createCollection({
      name: "衝突解決清單",
      collectionType: "custom",
      now: T0
    });
    const entryA = await local.useCases.entries.createEntry({
      collectionId: col.id,
      title: "項目 A 原名",
      status: "not_visited",
      now: T0
    });
    const entryB = await local.useCases.entries.createEntry({
      collectionId: col.id,
      title: "項目 B 原名",
      status: "not_visited",
      now: T0
    });

    const remote = await cloneStack(local);
    try {
      // Both sides edit both entryA and entryB
      await local.useCases.entries.updateEntry(entryA.id, {
        title: "項目 A（本機版）",
        status: "collected",
        now: T1
      });
      await local.useCases.entries.updateEntry(entryB.id, {
        title: "項目 B（本機版）",
        status: "planned",
        now: T1
      });

      await remote.useCases.entries.updateEntry(entryA.id, {
        title: "項目 A（備份版）",
        status: "planned",
        now: T2
      });
      await remote.useCases.entries.updateEntry(entryB.id, {
        title: "項目 B（備份版）",
        status: "collected",
        now: T2
      });

      const exported = await remote.backupService.exportCollectbox({
        now: T3,
        recordHistory: false
      });

      // Partial resolution (only entryA resolved, entryB missing) -> MUST reject with ZERO writes
      const beforeSnapshot = await local.repos.exportSnapshot({
        includeDeleted: true
      });
      const replaceSpy = vi.spyOn(local.repos, "replaceAllData");
      const clearSpy = vi.spyOn(local.blobStore, "clear");

      try {
        await local.backupService.importCollectboxMerge(exported.bytes, {
          recordHistory: false,
          resolutions: [
            { table: "collectionEntries", id: entryA.id, choice: "local" }
          ]
        });
        expect.unreachable("Expected MERGE_CONFLICTS for partial resolutions");
      } catch (error) {
        expect(error).toBeInstanceOf(BackupError);
        const err = error as BackupError;
        expect(err.code).toBe("MERGE_CONFLICTS");
        expect(err.conflicts).toHaveLength(1);
        expect(err.conflicts?.[0]?.id).toBe(entryB.id);
      }

      expect(replaceSpy).not.toHaveBeenCalled();
      expect(clearSpy).not.toHaveBeenCalled();
      expect(await local.repos.exportSnapshot({ includeDeleted: true })).toEqual(
        beforeSnapshot
      );

      // Complete resolutions: entryA -> local, entryB -> incoming
      const merged = await local.backupService.importCollectboxMerge(
        exported.bytes,
        {
          now: T3,
          recordHistory: false,
          resolutions: [
            { table: "collectionEntries", id: entryA.id, choice: "local" },
            { table: "collectionEntries", id: entryB.id, choice: "incoming" }
          ]
        }
      );

      expect(merged.resolvedConflictCount).toBe(2);
      expect(merged.merge.hasConflicts).toBe(false);
      expect(clearSpy).not.toHaveBeenCalled();

      const finalA = await local.repos.entries.getById(entryA.id);
      const finalB = await local.repos.entries.getById(entryB.id);
      expect(finalA?.title).toBe("項目 A（本機版）");
      expect(finalA?.status).toBe("collected");
      expect(finalB?.title).toBe("項目 B（備份版）");
      expect(finalB?.status).toBe("collected");
    } finally {
      await local.cleanup();
      await remote.cleanup();
    }
  });

  it("10. media sha256 conflict resolved as 'local' keeps local blob untouched, resolved as 'incoming' writes backup blob", async () => {
    const base = await createIsolatedStack();
    const col = await base.useCases.collections.createCollection({
      name: "媒體衝突解決",
      collectionType: "custom",
      now: T0
    });
    const entry = await base.useCases.entries.createEntry({
      collectionId: col.id,
      title: "照片項目",
      now: T0
    });
    const photo = await base.useCases.media.attachPhotoToEntry(
      entry.id,
      { data: LOCAL_PHOTO_BYTES, mimeType: "image/jpeg", now: T0 },
      { now: T0 }
    );

    const localChooseLocal = await cloneStack(base);
    const localChooseIncoming = await cloneStack(base);
    const remote = await cloneStack(base);

    try {
      const localV2Sha = await computeSha256(SHARED_PHOTO_LOCAL_V2);
      for (const stack of [localChooseLocal, localChooseIncoming]) {
        await stack.blobStore.put(
          photo.media.storageKey,
          SHARED_PHOTO_LOCAL_V2,
          "image/jpeg"
        );
        await stack.repos.media.update({
          ...photo.media,
          sizeBytes: SHARED_PHOTO_LOCAL_V2.byteLength,
          sha256: localV2Sha,
          updatedAt: T1
        });
      }

      const remoteV2Sha = await computeSha256(SHARED_PHOTO_INCOMING_V2);
      await remote.blobStore.put(
        photo.media.storageKey,
        SHARED_PHOTO_INCOMING_V2,
        "image/jpeg"
      );
      await remote.repos.media.update({
        ...photo.media,
        sizeBytes: SHARED_PHOTO_INCOMING_V2.byteLength,
        sha256: remoteV2Sha,
        updatedAt: T2
      });

      const exported = await remote.backupService.exportCollectbox({
        now: T3,
        recordHistory: false
      });

      // Choice = "local" -> blobStore.put NOT called, local original sha256 preserved
      const localPutSpy = vi.spyOn(localChooseLocal.blobStore, "put");
      const localClearSpy = vi.spyOn(localChooseLocal.blobStore, "clear");
      const resLocal = await localChooseLocal.backupService.importCollectboxMerge(
        exported.bytes,
        {
          now: T3,
          recordHistory: false,
          resolutions: [
            { table: "media", id: photo.media.id, choice: "local" }
          ]
        }
      );
      expect(resLocal.writtenBlobCount).toBe(0);
      expect(localPutSpy).not.toHaveBeenCalled();
      expect(localClearSpy).not.toHaveBeenCalled();
      expect(
        await computeSha256(
          (await localChooseLocal.blobStore.get(photo.media.storageKey))!
        )
      ).toBe(localV2Sha);

      // Choice = "incoming" -> backup blob written by storageKey, sha256 updated, blobStore.clear NOT called
      const incomingClearSpy = vi.spyOn(localChooseIncoming.blobStore, "clear");
      const resIncoming =
        await localChooseIncoming.backupService.importCollectboxMerge(
          exported.bytes,
          {
            now: T3,
            recordHistory: false,
            resolutions: [
              { table: "media", id: photo.media.id, choice: "incoming" }
            ]
          }
        );
      expect(resIncoming.writtenBlobCount).toBe(1);
      expect(incomingClearSpy).not.toHaveBeenCalled();
      expect(
        await computeSha256(
          (await localChooseIncoming.blobStore.get(photo.media.storageKey))!
        )
      ).toBe(remoteV2Sha);
      expect(
        (await localChooseIncoming.mediaService.verifyIntegrity(photo.media.id))
          .ok
      ).toBe(true);
    } finally {
      await base.cleanup();
      await localChooseLocal.cleanup();
      await localChooseIncoming.cleanup();
      await remote.cleanup();
    }
  });
});
