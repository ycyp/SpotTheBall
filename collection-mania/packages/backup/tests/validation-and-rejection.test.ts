import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { createId } from "@collection-mania/core";
import { createDexieRepositories } from "@collection-mania/database";
import {
  IndexedDbBlobStore,
  computeSha256,
  createMediaService
} from "@collection-mania/media";
import { createUseCases } from "@collection-mania/usecases";
import {
  BackupError,
  COLLECTBOX_CHECKSUMS_PATH,
  COLLECTBOX_MANIFEST_PATH,
  COLLECTBOX_ORIGINALS_PREFIX,
  createBackupService,
  inspectCollectbox,
  type ChecksumsFile
} from "../src/index.js";

const FIXED_NOW = "2026-11-27T00:00:00.000Z";
const SAMPLE_PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
const encoder = new TextEncoder();

async function createStackWithOneEntry() {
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

  const collection = await useCases.collections.createCollection({
    name: "原始本地清單",
    collectionType: "custom",
    now: FIXED_NOW
  });
  const entry = await useCases.entries.createEntry({
    collectionId: collection.id,
    title: "原始項目",
    now: FIXED_NOW
  });
  const photo = await useCases.media.attachPhotoToEntry(entry.id, {
    data: SAMPLE_PHOTO,
    mimeType: "image/jpeg",
    now: FIXED_NOW
  });

  return {
    repos,
    blobStore,
    mediaService,
    useCases,
    backupService,
    collection,
    entry,
    photo,
    async cleanup() {
      await blobStore.close();
      await repos.close();
    }
  };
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

describe(".collectbox validation & rejection guarantees (Spec §11, DATABASE_SCHEMA.md §7–8)", () => {
  it("rejects backup with newer schemaVersion and leaves existing local data untouched", async () => {
    const env = await createStackWithOneEntry();
    try {
      const exported = await env.backupService.exportCollectbox({
        now: FIXED_NOW
      });

      const newerSchemaArchive = await mutateZip(
        exported.bytes,
        async (zip) => {
          const manifest = JSON.parse(
            await zip.file(COLLECTBOX_MANIFEST_PATH)!.async("string")
          );
          manifest.schemaVersion = 2;
          zip.file(
            COLLECTBOX_MANIFEST_PATH,
            encoder.encode(JSON.stringify(manifest, null, 2))
          );
        },
        true
      );

      await expect(
        env.backupService.importCollectboxReplace(newerSchemaArchive)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "NEWER_SCHEMA_UNSUPPORTED"
      });

      // Existing local data must remain intact
      expect(
        await env.repos.collections.getById(env.collection.id)
      ).toBeDefined();
      expect(await env.blobStore.has(env.photo.media.storageKey)).toBe(true);
    } finally {
      await env.cleanup();
    }
  });

  it("rejects backup with older schemaVersion in Phase 1 (migration is Phase 3)", async () => {
    const env = await createStackWithOneEntry();
    try {
      const exported = await env.backupService.exportCollectbox({
        now: FIXED_NOW
      });

      await expect(
        inspectCollectbox(exported.bytes, { appSchemaVersion: 2 })
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "OLDER_SCHEMA_UNSUPPORTED"
      });
    } finally {
      await env.cleanup();
    }
  });

  it("rejects backup when file content or checksum is tampered with", async () => {
    const env = await createStackWithOneEntry();
    try {
      const exported = await env.backupService.exportCollectbox({
        now: FIXED_NOW
      });

      // Case A: tamper collections.json without updating checksums.json
      const tamperedJson = await mutateZip(
        exported.bytes,
        async (zip) => {
          const collections = JSON.parse(
            await zip.file("collections.json")!.async("string")
          );
          collections[0].name = "被竄改的名稱";
          zip.file("collections.json", encoder.encode(JSON.stringify(collections)));
        },
        false
      );

      await expect(
        env.backupService.importCollectboxReplace(tamperedJson)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "CHECKSUM_MISMATCH"
      });

      // Case B: tamper photo bytes AND recompute checksums.json -> caught by media.sha256 check
      const tamperedPhoto = await mutateZip(
        exported.bytes,
        (zip) => {
          zip.file(
            `${COLLECTBOX_ORIGINALS_PREFIX}${env.photo.media.storageKey}`,
            new Uint8Array([9, 9, 9, 9])
          );
        },
        true
      );

      await expect(
        env.backupService.importCollectboxReplace(tamperedPhoto)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "MEDIA_SHA256_MISMATCH"
      });

      // Case C: inject an unverified extra file not listed in checksums.json
      const extraFileZip = await mutateZip(
        exported.bytes,
        (zip) => {
          zip.file("injected.txt", "evil");
        },
        false
      );

      await expect(
        env.backupService.importCollectboxReplace(extraFileZip)
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "UNEXPECTED_ARCHIVE_FILE"
      });

      // Existing local data remains untouched
      expect(
        (await env.repos.collections.getById(env.collection.id))?.name
      ).toBe("原始本地清單");
    } finally {
      await env.cleanup();
    }
  });

  it("rejects backup containing CollectionEntry with status='visited' even with valid checksums", async () => {
    const env = await createStackWithOneEntry();
    try {
      const exported = await env.backupService.exportCollectbox({
        now: FIXED_NOW
      });

      const visitedStatusArchive = await mutateZip(
        exported.bytes,
        async (zip) => {
          const entries = JSON.parse(
            await zip.file("entries.json")!.async("string")
          );
          entries[0].status = "visited";
          zip.file("entries.json", encoder.encode(JSON.stringify(entries)));
        },
        true
      );

      try {
        await env.backupService.importCollectboxReplace(visitedStatusArchive);
        expect.unreachable("Expected importCollectboxReplace to reject status=visited");
      } catch (error) {
        expect(error).toBeInstanceOf(BackupError);
        const backupErr = error as BackupError;
        expect(backupErr.code).toBe("INTEGRITY_FAILED");
        expect(
          backupErr.issues?.some((i) => i.code === "INVALID_ENTRY_STATUS")
        ).toBe(true);
      }

      // Local DB untouched
      expect((await env.repos.entries.getById(env.entry.id))?.status).toBe(
        "not_visited"
      );
    } finally {
      await env.cleanup();
    }
  });

  it("rejects backup missing an original photo blob when includesOriginals=true (no silent missing photos)", async () => {
    const env = await createStackWithOneEntry();
    try {
      const exported = await env.backupService.exportCollectbox({
        now: FIXED_NOW
      });

      const missingPhotoArchive = await mutateZip(
        exported.bytes,
        (zip) => {
          zip.remove(
            `${COLLECTBOX_ORIGINALS_PREFIX}${env.photo.media.storageKey}`
          );
        },
        true
      );

      try {
        await env.backupService.importCollectboxReplace(missingPhotoArchive);
        expect.unreachable("Expected import to reject missing original photo");
      } catch (error) {
        expect(error).toBeInstanceOf(BackupError);
        const backupErr = error as BackupError;
        expect(backupErr.code).toBe("INTEGRITY_FAILED");
        expect(
          backupErr.issues?.some((i) => i.code === "MISSING_MEDIA_BLOB")
        ).toBe(true);
      }
    } finally {
      await env.cleanup();
    }
  });

  it("rejects non-ZIP corrupt bytes and refuses export when active media blob is missing", async () => {
    const env = await createStackWithOneEntry();
    try {
      await expect(
        env.backupService.importCollectboxReplace(
          new TextEncoder().encode("not a zip archive")
        )
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "INVALID_ARCHIVE"
      });

      // Remove active media blob from BlobStore -> export MUST fail rather than silently omitting photo
      await env.blobStore.delete(env.photo.media.storageKey);
      await expect(
        env.backupService.exportCollectbox({ includesOriginals: true })
      ).rejects.toMatchObject({
        name: "BackupError",
        code: "MISSING_MEDIA_BLOB"
      });
    } finally {
      await env.cleanup();
    }
  });
});
