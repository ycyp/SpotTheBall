import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { createId } from "@collection-mania/core";
import { createDexieRepositories } from "@collection-mania/database";
import { createSqliteRepositories } from "@collection-mania/database/sqlite";
import {
  IndexedDbBlobStore,
  buildThumbnailStorageKey,
  computeSha256,
  createMediaService,
  toUint8Array,
  type PhotoCompressor
} from "@collection-mania/media";
import { FileBlobStore } from "@collection-mania/media/file-blob-store";
import { createUseCases } from "@collection-mania/usecases";
import {
  COLLECTBOX_CHECKSUMS_PATH,
  COLLECTBOX_MANIFEST_PATH,
  createBackupService,
  type ChecksumsFile
} from "../src/index.js";

const T0 = "2026-11-29T00:00:00.000Z";
const T1 = "2026-11-29T01:00:00.000Z";
const T2 = "2026-11-29T02:00:00.000Z";

const DEXIE_ORIG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x10, 0x20, 0x30, 0x40, 0x50
]);
const DEXIE_THUMB_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xa1, 0xa2]);
const SQLITE_ORIG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x60, 0x70, 0x80, 0x90, 0xa0, 0xb0
]);
const SQLITE_THUMB_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xb1, 0xb2]);
const REBUILT_THUMB_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0xc1, 0xc2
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

async function createDexieStack(thumbBytes: Uint8Array) {
  const idb = new IDBFactory();
  const suffix = createId();
  const repos = createDexieRepositories({
    databaseName: `dexie-collectbox-${suffix}`,
    indexedDB: idb,
    IDBKeyRange
  });
  await repos.initialize();

  const blobStore = new IndexedDbBlobStore({
    databaseName: `dexie-blobs-${suffix}`,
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

async function createSqliteFileStack(thumbBytes: Uint8Array) {
  const tempRoot = await mkdtemp(join(tmpdir(), "collectbox-sqlite-stack-"));
  const repos = createSqliteRepositories({
    filename: join(tempRoot, "collectbox.sqlite")
  });
  await repos.initialize();

  const blobStore = new FileBlobStore({
    rootDir: join(tempRoot, "blobs")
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
      await repos.close();
      await rm(tempRoot, { recursive: true, force: true });
    }
  };
}

describe("Cross-engine .collectbox bidirectional restore (Dexie+IndexedDB <-> SQLite+FileBlobStore)", () => {
  it("exports from Dexie -> restores into SQLite+FileBlobStore -> adds data -> exports from SQLite -> restores into Dexie", async () => {
    const dexie = await createDexieStack(DEXIE_THUMB_BYTES);
    const sqlite = await createSqliteFileStack(REBUILT_THUMB_BYTES);

    try {
      // 1. Seed Dexie with collection + place + collected entry + Visit + photo/thumbnail + translation + custom field
      const col = await dexie.useCases.collections.createCollection({
        name: "跨引擎百名城",
        collectionType: "curated",
        now: T0
      });
      const place = await dexie.useCases.places.createPlace({
        name: "松江城",
        countryCode: "JP",
        latitude: 35.475,
        longitude: 133.0507,
        now: T0
      });
      const collectedEntry = await dexie.useCases.entries.createEntry({
        collectionId: col.id,
        placeId: place.id,
        title: "松江城",
        status: "collected",
        checkinRadiusMeters: 320,
        now: T0
      });
      const visit1 = await dexie.useCases.visits.markVisitedManual(
        collectedEntry.id,
        { notes: "Dexie 端造訪", rating: 5, now: T0 }
      );
      const dexiePhoto = await dexie.useCases.media.attachPhotoToEntry(
        collectedEntry.id,
        { data: DEXIE_ORIG_BYTES, mimeType: "image/jpeg", now: T0 },
        { isCover: true, now: T0 }
      );
      await dexie.repos.translations.upsert({
        id: createId(),
        ownerType: "entry",
        ownerId: collectedEntry.id,
        field: "title",
        locale: "en",
        text: "Matsue Castle",
        createdAt: T0,
        updatedAt: T0
      });
      const field = await dexie.repos.customFields.create({
        id: createId(),
        collectionId: col.id,
        key: "tier",
        label: "等級",
        fieldType: "text",
        sortOrder: 0,
        createdAt: T0,
        updatedAt: T0
      });
      await dexie.repos.fieldValues.upsert({
        id: createId(),
        entryId: collectedEntry.id,
        fieldId: field.id,
        value: "國寶",
        createdAt: T0,
        updatedAt: T0
      });

      // 2. Dexie exports .collectbox -> SQLite + FileBlobStore imports via replace (unchanged packages/backup)
      const dexieExport = await dexie.backupService.exportCollectbox({
        now: T1,
        recordHistory: false
      });
      expect(dexieExport.manifest.includesOriginals).toBe(true);
      expect(dexieExport.manifest.includesThumbnails).toBe(true);

      const sqliteRestore = await sqlite.backupService.importCollectboxReplace(
        dexieExport.bytes,
        { now: T1, recordHistory: false }
      );
      expect(sqliteRestore.integrity.ok).toBe(true);
      expect(sqliteRestore.restoredBlobCount).toBe(1);
      expect(sqliteRestore.restoredThumbnailCount).toBe(1);

      // Verify identical UUIDs, entry.status="collected" (NEVER "visited"), sha256, original bytes & thumbnail
      const sqliteDetail = await sqlite.useCases.entries.getEntryDetail(
        collectedEntry.id
      );
      expect(sqliteDetail).toBeDefined();
      expect(sqliteDetail?.entry.id).toBe(collectedEntry.id);
      expect(sqliteDetail?.entry.collectionId).toBe(col.id);
      expect(sqliteDetail?.entry.placeId).toBe(place.id);
      expect(sqliteDetail?.entry.status).toBe("collected");
      expect(sqliteDetail?.entry.status).not.toBe("visited");
      expect(sqliteDetail?.entry.checkinRadiusMeters).toBe(320);
      expect(sqliteDetail?.display.badges).toEqual(["collected", "visited"]);
      expect(sqliteDetail?.visits[0]?.id).toBe(visit1.visit.id);
      expect(sqliteDetail?.media[0]?.media.id).toBe(dexiePhoto.media.id);
      expect(sqliteDetail?.media[0]?.media.sha256).toBe(
        dexiePhoto.media.sha256
      );

      const sqliteOrig = await sqlite.useCases.media.getPhotoBlob(
        dexiePhoto.media.id
      );
      expect(sqliteOrig).toBeDefined();
      const sqliteOrigBytes = await toUint8Array(sqliteOrig!.blob);
      expect(Array.from(sqliteOrigBytes)).toEqual(Array.from(DEXIE_ORIG_BYTES));
      expect(await computeSha256(sqliteOrigBytes)).toBe(
        dexiePhoto.media.sha256
      );

      const dexieThumbKey = buildThumbnailStorageKey(
        dexiePhoto.media.storageKey
      );
      expect(await sqlite.blobStore.has(dexieThumbKey)).toBe(true);
      const sqliteThumb = await sqlite.useCases.media.getThumbnailBlob(
        dexiePhoto.media.id
      );
      expect(sqliteThumb?.rebuilt).toBe(false);
      expect(sqliteThumb?.thumbnailKey).toBe(dexieThumbKey);
      expect(Array.from(await toUint8Array(sqliteThumb!.blob))).toEqual(
        Array.from(DEXIE_THUMB_BYTES)
      );

      // Evicting thumbnail on FileBlobStore rebuilds cleanly from original without altering original/sha256
      await sqlite.blobStore.delete(dexieThumbKey);
      const rebuiltThumb = await sqlite.useCases.media.getThumbnailBlob(
        dexiePhoto.media.id
      );
      expect(rebuiltThumb?.rebuilt).toBe(true);
      expect(Array.from(await toUint8Array(rebuiltThumb!.blob))).toEqual(
        Array.from(REBUILT_THUMB_BYTES)
      );
      expect(
        (await sqlite.mediaService.verifyIntegrity(dexiePhoto.media.id)).ok
      ).toBe(true);

      // Verify SQLite backup path still rejects newer schemaVersion=2
      const zip = await JSZip.loadAsync(dexieExport.bytes);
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
        sqlite.backupService.importCollectboxReplace(newerBytes)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "NEWER_SCHEMA_UNSUPPORTED"
      });

      // 3. Reverse direction: SQLite adds new entry + visit + photo -> exports -> Dexie imports
      const sqliteEntry = await sqlite.useCases.entries.createEntry({
        collectionId: col.id,
        title: "姬路城",
        status: "planned",
        now: T2
      });
      const visit2 = await sqlite.useCases.visits.markVisitedManual(
        sqliteEntry.id,
        { notes: "SQLite 端造訪", now: T2 }
      );
      const sqlitePhoto = await sqlite.useCases.media.attachPhotoToEntry(
        sqliteEntry.id,
        { data: SQLITE_ORIG_BYTES, mimeType: "image/jpeg", now: T2 },
        { now: T2 }
      );
      await sqlite.blobStore.put(
        buildThumbnailStorageKey(sqlitePhoto.media.storageKey),
        SQLITE_THUMB_BYTES,
        "image/jpeg"
      );

      const sqliteExport = await sqlite.backupService.exportCollectbox({
        now: T2,
        recordHistory: false
      });
      expect(sqliteExport.manifest.includesOriginals).toBe(true);
      expect(sqliteExport.manifest.includesThumbnails).toBe(true);

      const dexieRestore = await dexie.backupService.importCollectboxReplace(
        sqliteExport.bytes,
        { now: T2, recordHistory: false }
      );
      expect(dexieRestore.integrity.ok).toBe(true);
      expect(dexieRestore.restoredBlobCount).toBe(2);
      expect(dexieRestore.restoredThumbnailCount).toBe(2);

      // Verify both entries, visits, original bytes, sha256, and thumbnails back on Dexie
      const dexieRestoredCollected = await dexie.useCases.entries.getEntryDetail(
        collectedEntry.id
      );
      expect(dexieRestoredCollected?.entry.status).toBe("collected");
      expect(dexieRestoredCollected?.display.badges).toEqual([
        "collected",
        "visited"
      ]);

      const dexieRestoredPlanned = await dexie.useCases.entries.getEntryDetail(
        sqliteEntry.id
      );
      expect(dexieRestoredPlanned?.entry.id).toBe(sqliteEntry.id);
      expect(dexieRestoredPlanned?.entry.status).toBe("planned");
      expect(dexieRestoredPlanned?.entry.status).not.toBe("visited");
      expect(dexieRestoredPlanned?.visits[0]?.id).toBe(visit2.visit.id);
      expect(dexieRestoredPlanned?.display.isVisited).toBe(true);
      expect(dexieRestoredPlanned?.display.badges).toEqual(["visited"]);

      const dexieRestoredSqlOrig = await dexie.useCases.media.getPhotoBlob(
        sqlitePhoto.media.id
      );
      expect(
        Array.from(await toUint8Array(dexieRestoredSqlOrig!.blob))
      ).toEqual(Array.from(SQLITE_ORIG_BYTES));
      expect(
        (await dexie.mediaService.verifyIntegrity(sqlitePhoto.media.id)).ok
      ).toBe(true);

      const dexieRestoredSqlThumb = await dexie.useCases.media.getThumbnailBlob(
        sqlitePhoto.media.id
      );
      expect(dexieRestoredSqlThumb?.rebuilt).toBe(false);
      expect(
        Array.from(await toUint8Array(dexieRestoredSqlThumb!.blob))
      ).toEqual(Array.from(SQLITE_THUMB_BYTES));
    } finally {
      await dexie.cleanup();
      await sqlite.cleanup();
    }
  });
});
