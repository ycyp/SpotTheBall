import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  SCHEMA_VERSION,
  createId
} from "@collection-mania/core";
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
  COLLECTBOX_CHECKSUMS_PATH,
  COLLECTBOX_MANIFEST_PATH,
  COLLECTBOX_ORIGINALS_PREFIX,
  COLLECTBOX_THUMBNAILS_PREFIX,
  createBackupService
} from "../src/index.js";

const FIXED_NOW = "2026-11-27T00:00:00.000Z";
const PHOTO_A_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xaa,
  0xbb
]);
const PHOTO_B_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x11, 0x22, 0x33, 0x44, 0x55
]);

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

describe(".collectbox export & full-replace restore round-trip (Acceptance #6)", () => {
  it("exports collections, entries, visits, photos, and metadata -> clears DB & BlobStore -> restores identically", async () => {
    const source = await createIsolatedStack();
    const target = await createIsolatedStack();

    try {
      // 1. Seed source stack with realistic data
      const collection = await source.useCases.collections.createCollection({
        name: "日本職棒球場",
        description: "12 球團主場收集",
        collectionType: "curated",
        now: FIXED_NOW
      });

      const place = await source.useCases.places.createPlace({
        name: "東京ドーム",
        countryCode: "JP",
        latitude: 35.7056,
        longitude: 139.7519,
        address: "東京都文京区後楽1-3-61",
        timezone: "Asia/Tokyo",
        now: FIXED_NOW
      });

      const collectedEntry = await source.useCases.entries.createEntry({
        collectionId: collection.id,
        placeId: place.id,
        title: "東京巨蛋",
        status: "collected",
        checkinRadiusMeters: 350,
        now: FIXED_NOW
      });

      const plannedEntry = await source.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "甲子園球場",
        status: "planned",
        now: FIXED_NOW
      });

      const deletedEntry = await source.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "已刪除測試項",
        status: "not_visited",
        now: FIXED_NOW
      });
      await source.useCases.entries.deleteEntry(deletedEntry.id, {
        deletedAt: "2026-11-27T00:30:00.000Z"
      });

      // Manual visit on collectedEntry (status MUST stay "collected")
      const visitRes = await source.useCases.visits.markVisitedManual(
        collectedEntry.id,
        {
          visitedAt: "2026-08-20T09:30:00.000Z",
          timezone: "Asia/Tokyo",
          notes: "現場氣氛超棒",
          rating: 5,
          now: FIXED_NOW
        }
      );

      // Attach photos to entry and visit
      const entryPhoto = await source.useCases.media.attachPhotoToEntry(
        collectedEntry.id,
        {
          data: PHOTO_A_BYTES,
          mimeType: "image/jpeg",
          width: 1600,
          height: 1200,
          exifStripped: true,
          now: FIXED_NOW
        },
        { isCover: true, now: FIXED_NOW }
      );

      const visitPhoto = await source.useCases.media.attachPhotoToVisit(
        visitRes.visit.id,
        {
          data: PHOTO_B_BYTES,
          mimeType: "image/jpeg",
          now: FIXED_NOW
        },
        { now: FIXED_NOW }
      );

      // Add translation & custom field
      await source.repos.translations.upsert({
        id: createId(),
        ownerType: "entry",
        ownerId: collectedEntry.id,
        field: "title",
        locale: "en",
        text: "Tokyo Dome",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });
      const customField = await source.repos.customFields.create({
        id: createId(),
        collectionId: collection.id,
        key: "league",
        label: "聯盟",
        fieldType: "select",
        sortOrder: 0,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });
      await source.repos.fieldValues.upsert({
        id: createId(),
        entryId: collectedEntry.id,
        fieldId: customField.id,
        value: "Central",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });

      // 2. Export .collectbox
      const deviceId = createId();
      const exported = await source.backupService.exportCollectbox({
        appVersion: "0.1.0",
        deviceId,
        includesOriginals: true,
        includesDeleted: true,
        now: "2026-11-27T01:00:00.000Z"
      });

      // Verify manifest structure
      expect(exported.manifest).toEqual({
        format: BACKUP_FORMAT,
        formatVersion: BACKUP_FORMAT_VERSION,
        schemaVersion: SCHEMA_VERSION,
        appVersion: "0.1.0",
        createdAt: "2026-11-27T01:00:00.000Z",
        deviceId,
        includesOriginals: true,
        includesThumbnails: true,
        includesDeleted: true,
        counts: {
          collections: 1,
          entries: 3, // includes 1 soft-deleted entry
          places: 1,
          visits: 1,
          media: 2
        }
      });

      // Verify ZIP archive layout per Spec v1.2 §11.1
      const zip = await JSZip.loadAsync(exported.bytes);
      expect(zip.file(COLLECTBOX_MANIFEST_PATH)).not.toBeNull();
      expect(zip.file("collections.json")).not.toBeNull();
      expect(zip.file("entries.json")).not.toBeNull();
      expect(zip.file("places.json")).not.toBeNull();
      expect(zip.file("visits.json")).not.toBeNull();
      expect(zip.file("media.json")).not.toBeNull();
      expect(zip.file("entry_media.json")).not.toBeNull();
      expect(zip.file("visit_media.json")).not.toBeNull();
      expect(zip.file("custom_fields.json")).not.toBeNull();
      expect(zip.file("translations.json")).not.toBeNull();
      expect(zip.file(COLLECTBOX_CHECKSUMS_PATH)).not.toBeNull();
      expect(
        zip.file(`${COLLECTBOX_ORIGINALS_PREFIX}${entryPhoto.media.storageKey}`)
      ).not.toBeNull();
      expect(
        zip.file(`${COLLECTBOX_ORIGINALS_PREFIX}${visitPhoto.media.storageKey}`)
      ).not.toBeNull();
      expect(
        zip.file(`${COLLECTBOX_THUMBNAILS_PREFIX}${entryPhoto.media.storageKey}`)
      ).not.toBeNull();
      expect(
        zip.file(`${COLLECTBOX_THUMBNAILS_PREFIX}${visitPhoto.media.storageKey}`)
      ).not.toBeNull();

      // 3. Seed target with unrelated stale data + blob to verify full replace clears it cleanly
      const staleCollection =
        await target.useCases.collections.createCollection({
          name: "舊的本地資料（應被覆蓋）",
          collectionType: "custom",
          now: FIXED_NOW
        });
      const staleEntry = await target.useCases.entries.createEntry({
        collectionId: staleCollection.id,
        title: "舊項目",
        now: FIXED_NOW
      });
      const stalePhoto = await target.useCases.media.attachPhotoToEntry(
        staleEntry.id,
        {
          data: new Uint8Array([1, 2, 3, 4]),
          mimeType: "image/jpeg",
          now: FIXED_NOW
        }
      );

      // Preview inspect MUST NOT modify target DB or BlobStore
      const inspected = await target.backupService.inspectCollectbox(
        exported.bytes
      );
      expect(inspected.manifest).toEqual(exported.manifest);
      expect(await target.repos.collections.getById(staleCollection.id)).toBeDefined();

      // 4. Full-replace import into target
      const imported = await target.backupService.importCollectboxReplace(
        exported.bytes,
        {
          fileName: exported.fileName,
          now: "2026-11-27T02:00:00.000Z"
        }
      );

      expect(imported.manifest).toEqual(exported.manifest);
      expect(imported.restoredBlobCount).toBe(2);
      expect(imported.restoredThumbnailCount).toBe(2);
      expect(imported.integrity.ok).toBe(true);
      expect(
        await target.blobStore.has(
          buildThumbnailStorageKey(entryPhoto.media.storageKey)
        )
      ).toBe(true);
      expect(
        await target.blobStore.has(
          buildThumbnailStorageKey(visitPhoto.media.storageKey)
        )
      ).toBe(true);
      expect(imported.integrity.derivedVisitedByEntryId[collectedEntry.id]).toBe(
        true
      );
      expect(imported.integrity.derivedVisitedByEntryId[plannedEntry.id]).toBe(
        false
      );

      // Stale data & stale blob were replaced
      expect(
        await target.repos.collections.getById(staleCollection.id)
      ).toBeUndefined();
      expect(await target.blobStore.has(stalePhoto.media.storageKey)).toBe(
        false
      );

      // Restored rows match source
      const restoredCollection = await target.useCases.collections.getCollection(
        collection.id
      );
      expect(restoredCollection?.name).toBe("日本職棒球場");

      const restoredDetail = await target.useCases.entries.getEntryDetail(
        collectedEntry.id
      );
      expect(restoredDetail).toBeDefined();
      // Derived isVisited MUST NOT overwrite persisted status="collected"
      expect(restoredDetail?.entry.status).toBe("collected");
      expect(restoredDetail?.entry.checkinRadiusMeters).toBe(350);
      expect(restoredDetail?.display.isCollected).toBe(true);
      expect(restoredDetail?.display.isVisited).toBe(true);
      expect(restoredDetail?.display.visitCount).toBe(1);
      expect(restoredDetail?.display.badges).toEqual(["collected", "visited"]);
      expect(restoredDetail?.place?.name).toBe("東京ドーム");
      expect(restoredDetail?.media).toHaveLength(1);
      expect(restoredDetail?.media[0]?.media.id).toBe(entryPhoto.media.id);
      expect(restoredDetail?.visitMediaByVisitId[visitRes.visit.id]).toHaveLength(
        1
      );

      // Soft-deleted tombstone preserved when includesDeleted=true
      expect(await target.repos.entries.getById(deletedEntry.id)).toBeUndefined();
      const restoredTombstone = await target.repos.entries.getById(
        deletedEntry.id,
        { includeDeleted: true }
      );
      expect(restoredTombstone?.deletedAt).toBe("2026-11-27T00:30:00.000Z");

      // Restored photo bytes & SHA-256 match identically
      const restoredBlobA = await target.useCases.media.getPhotoBlob(
        entryPhoto.media.id
      );
      expect(restoredBlobA).toBeDefined();
      const restoredBytesA = await toUint8Array(restoredBlobA!.blob);
      expect(Array.from(restoredBytesA)).toEqual(Array.from(PHOTO_A_BYTES));
      expect(await computeSha256(restoredBytesA)).toBe(entryPhoto.media.sha256);
      expect(
        (await target.mediaService.verifyIntegrity(entryPhoto.media.id)).ok
      ).toBe(true);
      expect(
        (await target.mediaService.verifyIntegrity(visitPhoto.media.id)).ok
      ).toBe(true);

      // Translations & custom field values restored
      const restoredTranslations = await target.repos.translations.listByOwner(
        "entry",
        collectedEntry.id
      );
      expect(restoredTranslations).toHaveLength(1);
      expect(restoredTranslations[0]?.text).toBe("Tokyo Dome");

      const restoredValues = await target.repos.fieldValues.listByEntry(
        collectedEntry.id
      );
      expect(restoredValues).toHaveLength(1);
      expect(restoredValues[0]?.value).toBe("Central");

      // Completion rate matches source (1 completed out of 2 active non-excluded entries)
      const progress = await target.useCases.collections.getCollectionProgress(
        collection.id
      );
      expect(progress?.stats.completedCount).toBe(1);
      expect(progress?.stats.eligibleCount).toBe(2);
      expect(progress?.stats.rate).toBe(0.5);
    } finally {
      await source.cleanup();
      await target.cleanup();
    }
  });
});
