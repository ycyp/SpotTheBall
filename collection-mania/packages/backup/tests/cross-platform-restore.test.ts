import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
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
import { createBackupService } from "../src/index.js";

const T0 = "2026-11-29T00:00:00.000Z";
const T1 = "2026-11-29T01:00:00.000Z";
const T2 = "2026-11-29T02:00:00.000Z";

const WEB_ORIGINAL_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x10, 0x20, 0x30, 0x40, 0x50, 0x60
]);
const WEB_THUMB_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xa1, 0xa2]);
const APP_ORIGINAL_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x70, 0x80, 0x90, 0xa0, 0xb0
]);
const APP_THUMB_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xb1, 0xb2]);
const REBUILT_THUMB_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0xc1, 0xc2
]);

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

/**
 * Creates a completely isolated device stack (separate IDBFactory + distinct DB/BlobStore names)
 * simulating Web Browser vs Capacitor WebView (Spec v1.2 §10.3, §11.1).
 */
async function createIsolatedDevice(
  devicePrefix: "web" | "capacitor-webview",
  thumbBytes: Uint8Array
) {
  const idb = new IDBFactory();
  const suffix = createId();
  const repos = createDexieRepositories({
    databaseName: `${devicePrefix}-collectbox-${suffix}`,
    indexedDB: idb,
    IDBKeyRange
  });
  await repos.initialize();

  const blobStore = new IndexedDbBlobStore({
    databaseName: `${devicePrefix}-blobs-${suffix}`,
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

describe("Cross-platform .collectbox bidirectional restore (Web <-> Capacitor WebView)", () => {
  it("transfers collections, entries, visits, original photos, and thumbnails between two isolated Dexie devices without mutating UUIDs or entry.status", async () => {
    const webDevice = await createIsolatedDevice("web", WEB_THUMB_BYTES);
    const appDevice = await createIsolatedDevice(
      "capacitor-webview",
      REBUILT_THUMB_BYTES
    );

    try {
      // 1. Web device creates collection + place + entry (status="collected") + visit + photo (with thumbnail)
      const col = await webDevice.useCases.collections.createCollection({
        name: "跨平台球場收藏",
        collectionType: "curated",
        now: T0
      });
      const place = await webDevice.useCases.places.createPlace({
        name: "東京巨蛋",
        countryCode: "JP",
        latitude: 35.7056,
        longitude: 139.7519,
        now: T0
      });
      const entry = await webDevice.useCases.entries.createEntry({
        collectionId: col.id,
        placeId: place.id,
        title: "東京巨蛋",
        status: "collected",
        checkinRadiusMeters: 300,
        now: T0
      });
      const visit1 = await webDevice.useCases.visits.markVisitedManual(
        entry.id,
        { notes: "Web 裝置補登", now: T0 }
      );
      const webPhoto = await webDevice.useCases.media.attachPhotoToEntry(
        entry.id,
        { data: WEB_ORIGINAL_BYTES, mimeType: "image/jpeg", now: T0 },
        { isCover: true, now: T0 }
      );
      const webThumbKey = buildThumbnailStorageKey(webPhoto.media.storageKey);

      // 2. Web exports .collectbox -> Capacitor WebView restores via importCollectboxReplace
      const webExport = await webDevice.backupService.exportCollectbox({
        now: T1,
        recordHistory: false
      });
      expect(webExport.manifest.includesOriginals).toBe(true);
      expect(webExport.manifest.includesThumbnails).toBe(true);

      const appRestored = await appDevice.backupService.importCollectboxReplace(
        webExport.bytes,
        { now: T1, recordHistory: false }
      );
      expect(appRestored.integrity.ok).toBe(true);
      expect(appRestored.restoredBlobCount).toBe(1);
      expect(appRestored.restoredThumbnailCount).toBe(1);

      // Assert same UUIDs, entry.status is NEVER "visited", media.sha256 & original bytes identical
      const appDetail = await appDevice.useCases.entries.getEntryDetail(
        entry.id
      );
      expect(appDetail).toBeDefined();
      expect(appDetail?.entry.id).toBe(entry.id);
      expect(appDetail?.entry.collectionId).toBe(col.id);
      expect(appDetail?.entry.placeId).toBe(place.id);
      expect(appDetail?.entry.status).toBe("collected");
      expect(appDetail?.entry.status).not.toBe("visited");
      expect(appDetail?.entry.checkinRadiusMeters).toBe(300);
      expect(appDetail?.display.badges).toEqual(["collected", "visited"]);
      expect(appDetail?.visits[0]?.id).toBe(visit1.visit.id);
      expect(appDetail?.media[0]?.media.id).toBe(webPhoto.media.id);
      expect(appDetail?.media[0]?.media.sha256).toBe(webPhoto.media.sha256);

      const appOrig = await appDevice.useCases.media.getPhotoBlob(
        webPhoto.media.id
      );
      expect(appOrig).toBeDefined();
      const appOrigBytes = await toUint8Array(appOrig!.blob);
      expect(Array.from(appOrigBytes)).toEqual(Array.from(WEB_ORIGINAL_BYTES));
      expect(await computeSha256(appOrigBytes)).toBe(webPhoto.media.sha256);

      // Thumbnail key thumbnails/{storageKey} is readable immediately (rebuilt: false)
      expect(await appDevice.blobStore.has(webThumbKey)).toBe(true);
      const appThumb = await appDevice.useCases.media.getThumbnailBlob(
        webPhoto.media.id
      );
      expect(appThumb).toBeDefined();
      expect(appThumb?.thumbnailKey).toBe(webThumbKey);
      expect(appThumb?.rebuilt).toBe(false);
      expect(Array.from(await toUint8Array(appThumb!.blob))).toEqual(
        Array.from(WEB_THUMB_BYTES)
      );

      // If thumbnail is evicted on App WebView, getThumbnailBlob rebuilds cleanly from original
      await appDevice.blobStore.delete(webThumbKey);
      const rebuiltThumb = await appDevice.useCases.media.getThumbnailBlob(
        webPhoto.media.id
      );
      expect(rebuiltThumb?.rebuilt).toBe(true);
      expect(Array.from(await toUint8Array(rebuiltThumb!.blob))).toEqual(
        Array.from(REBUILT_THUMB_BYTES)
      );
      expect(
        (await appDevice.mediaService.verifyIntegrity(webPhoto.media.id)).ok
      ).toBe(true);

      // 3. Bidirectional: App WebView adds a new entry + photo, exports .collectbox -> Web restores
      const appEntry = await appDevice.useCases.entries.createEntry({
        collectionId: col.id,
        title: "甲子園球場",
        status: "planned",
        now: T2
      });
      await appDevice.blobStore.put(
        buildThumbnailStorageKey(webPhoto.media.storageKey),
        APP_THUMB_BYTES,
        "image/jpeg"
      );
      const appPhoto = await appDevice.useCases.media.attachPhotoToEntry(
        appEntry.id,
        { data: APP_ORIGINAL_BYTES, mimeType: "image/jpeg", now: T2 },
        { now: T2 }
      );

      const appExport = await appDevice.backupService.exportCollectbox({
        now: T2,
        recordHistory: false
      });
      expect(appExport.manifest.includesOriginals).toBe(true);
      expect(appExport.manifest.includesThumbnails).toBe(true);

      const webRestored = await webDevice.backupService.importCollectboxReplace(
        appExport.bytes,
        { now: T2, recordHistory: false }
      );
      expect(webRestored.integrity.ok).toBe(true);
      expect(webRestored.restoredBlobCount).toBe(2);
      expect(webRestored.restoredThumbnailCount).toBe(2);

      const webRestoredAppEntry = await webDevice.repos.entries.getById(
        appEntry.id
      );
      expect(webRestoredAppEntry?.id).toBe(appEntry.id);
      expect(webRestoredAppEntry?.status).toBe("planned");

      const webRestoredAppOrig = await webDevice.useCases.media.getPhotoBlob(
        appPhoto.media.id
      );
      expect(Array.from(await toUint8Array(webRestoredAppOrig!.blob))).toEqual(
        Array.from(APP_ORIGINAL_BYTES)
      );
      expect(
        (await webDevice.mediaService.verifyIntegrity(appPhoto.media.id)).ok
      ).toBe(true);
      expect(
        (await webDevice.mediaService.verifyIntegrity(webPhoto.media.id)).ok
      ).toBe(true);
    } finally {
      await webDevice.cleanup();
      await appDevice.cleanup();
    }
  });
});
