import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { createId } from "@collection-mania/core";
import { createDexieRepositories } from "@collection-mania/database";
import { createSqliteRepositories } from "@collection-mania/database/sqlite";
import {
  InMemoryBlobStore,
  IndexedDbBlobStore,
  buildThumbnailStorageKey,
  computeSha256,
  createMediaService,
  toUint8Array,
  type PhotoCompressor
} from "@collection-mania/media";
import { createUseCases } from "@collection-mania/usecases";
import { bootstrapRuntimeStorage } from "../../../apps/web/src/lib/native-storage-bootstrap.js";

const T0 = "2026-11-29T00:00:00.000Z";
const ORIG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
const THUMB_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xa1, 0xa2]);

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

function createDexiePair(idb: IDBFactory, suffix: string) {
  return {
    repos: createDexieRepositories({
      databaseName: `dexie-boot-${suffix}`,
      indexedDB: idb,
      IDBKeyRange
    }),
    blobStore: new IndexedDbBlobStore({
      databaseName: `dexie-boot-blobs-${suffix}`,
      indexedDB: idb
    })
  };
}

describe("bootstrapRuntimeStorage (Web Dexie vs Native SQLite + safe Dexie->SQLite migration)", () => {
  it("1. Web path strictly selects Dexie and never touches SQLite or runs migration", async () => {
    const idb = new IDBFactory();
    const suffix = createId();
    const createSqlite = vi.fn();

    const selected = await bootstrapRuntimeStorage({
      isNative: false,
      createDexie: () => createDexiePair(idb, suffix),
      createSqlite
    });

    try {
      expect(selected.engine).toBe("dexie");
      expect(selected.migratedFromDexie).toBe(false);
      expect(selected.migrationError).toBeUndefined();
      expect(createSqlite).not.toHaveBeenCalled();
    } finally {
      await selected.repos.close();
      await selected.blobStore.close?.();
    }
  });

  it("2. Native path with existing Dexie data migrates via .collectbox into SQLite (preserving UUIDs, status, sha256, originals & thumbnails)", async () => {
    const idb = new IDBFactory();
    const suffix = createId();

    // Seed existing native WebView Dexie with collection + collected entry + visit + photo + thumbnail
    const seed = createDexiePair(idb, suffix);
    await seed.repos.initialize();
    const seedMedia = createMediaService({
      repos: seed.repos,
      blobStore: seed.blobStore,
      thumbnailer: stubThumbnailer
    });
    const seedUseCases = createUseCases({
      repos: seed.repos,
      mediaService: seedMedia
    });

    const col = await seedUseCases.collections.createCollection({
      name: "既有 Dexie 清單",
      collectionType: "curated",
      now: T0
    });
    const entry = await seedUseCases.entries.createEntry({
      collectionId: col.id,
      title: "東京巨蛋",
      status: "collected",
      checkinRadiusMeters: 250,
      now: T0
    });
    const visit = await seedUseCases.visits.markVisitedManual(entry.id, {
      notes: "遷移前造訪",
      now: T0
    });
    const photo = await seedUseCases.media.attachPhotoToEntry(
      entry.id,
      { data: ORIG_BYTES, mimeType: "image/jpeg", now: T0 },
      { isCover: true, now: T0 }
    );
    await seed.repos.close();
    await seed.blobStore.close();

    // Native first boot with empty SQLite -> migrates Dexie -> SQLite cleanly
    const sqliteRepos = createSqliteRepositories({ filename: ":memory:" });
    const sqliteBlobStore = new InMemoryBlobStore();

    const selected = await bootstrapRuntimeStorage({
      isNative: true,
      createDexie: () => createDexiePair(idb, suffix),
      createSqlite: () => ({ repos: sqliteRepos, blobStore: sqliteBlobStore })
    });

    try {
      expect(selected.engine).toBe("sqlite");
      expect(selected.migratedFromDexie).toBe(true);
      expect(selected.migrationError).toBeUndefined();

      const migratedEntry = await selected.repos.entries.getById(entry.id);
      expect(migratedEntry?.id).toBe(entry.id);
      expect(migratedEntry?.status).toBe("collected");
      expect(migratedEntry?.checkinRadiusMeters).toBe(250);
      expect(await selected.repos.visits.getById(visit.visit.id)).toBeDefined();

      const migratedMedia = await selected.repos.media.getById(photo.media.id);
      expect(migratedMedia?.sha256).toBe(photo.media.sha256);

      const origBlob = await selected.blobStore.get(photo.media.storageKey);
      expect(Array.from(await toUint8Array(origBlob!))).toEqual(
        Array.from(ORIG_BYTES)
      );
      expect(await computeSha256(origBlob!)).toBe(photo.media.sha256);

      const thumbBlob = await selected.blobStore.get(
        buildThumbnailStorageKey(photo.media.storageKey)
      );
      expect(Array.from(await toUint8Array(thumbBlob!))).toEqual(
        Array.from(THUMB_BYTES)
      );

      // Subsequent native launch when SQLite already has data -> stays on SQLite without re-migrating
      const secondDexieSpy = vi.fn(() => createDexiePair(idb, suffix));
      const secondBoot = await bootstrapRuntimeStorage({
        isNative: true,
        createDexie: secondDexieSpy,
        createSqlite: () => ({ repos: sqliteRepos, blobStore: sqliteBlobStore })
      });
      expect(secondBoot.engine).toBe("sqlite");
      expect(secondBoot.migratedFromDexie).toBe(false);
      expect(secondDexieSpy).not.toHaveBeenCalled();
    } finally {
      await selected.repos.close();
    }
  });

  it("3. Native path falls back safely to Dexie with error message and ZERO data loss if SQLite fails", async () => {
    const idb = new IDBFactory();
    const suffix = createId();

    const seed = createDexiePair(idb, suffix);
    await seed.repos.initialize();
    const seedMedia = createMediaService({
      repos: seed.repos,
      blobStore: seed.blobStore,
      thumbnailer: stubThumbnailer
    });
    const seedUseCases = createUseCases({
      repos: seed.repos,
      mediaService: seedMedia
    });
    const col = await seedUseCases.collections.createCollection({
      name: "不可遺失清單",
      collectionType: "custom",
      now: T0
    });
    const entry = await seedUseCases.entries.createEntry({
      collectionId: col.id,
      title: "不可遺失項目",
      status: "collected",
      now: T0
    });
    const photo = await seedUseCases.media.attachPhotoToEntry(
      entry.id,
      { data: ORIG_BYTES, mimeType: "image/jpeg", now: T0 },
      { now: T0 }
    );
    await seed.repos.close();
    await seed.blobStore.close();

    // Simulate SQLite plugin open failure
    const selected = await bootstrapRuntimeStorage({
      isNative: true,
      createDexie: () => createDexiePair(idb, suffix),
      createSqlite: () => {
        throw new Error("Simulated SQLite native plugin failure");
      }
    });

    try {
      expect(selected.engine).toBe("dexie");
      expect(selected.migratedFromDexie).toBe(false);
      expect(selected.migrationError).toContain(
        "Simulated SQLite native plugin failure"
      );

      // Existing Dexie rows & photo blobs MUST remain 100% intact
      expect(
        (await selected.repos.collections.getById(col.id))?.name
      ).toBe("不可遺失清單");
      expect((await selected.repos.entries.getById(entry.id))?.status).toBe(
        "collected"
      );
      expect(await selected.blobStore.has(photo.media.storageKey)).toBe(true);
    } finally {
      await selected.repos.close();
      await selected.blobStore.close?.();
    }
  });
});
