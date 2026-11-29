import JSZip from "jszip";
import {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  backupManifestSchema,
  createId,
  storageKeySchema,
  type BackupManifest
} from "@collection-mania/core";
import {
  validateDatabaseSnapshot,
  type DatabaseSnapshot
} from "@collection-mania/database";
import {
  buildThumbnailStorageKey,
  computeSha256,
  toUint8Array
} from "@collection-mania/media";
import {
  BackupError,
  COLLECTBOX_CHECKSUMS_PATH,
  COLLECTBOX_MANIFEST_PATH,
  COLLECTBOX_ORIGINALS_PREFIX,
  COLLECTBOX_TABLE_PATHS,
  COLLECTBOX_THUMBNAILS_PREFIX,
  type BackupServiceDeps,
  type ChecksumsFile,
  type ExportCollectboxOptions,
  type ExportCollectboxResult
} from "./types.js";

const textEncoder = new TextEncoder();

function encodeJson(value: unknown): Uint8Array {
  return textEncoder.encode(`${JSON.stringify(value, null, 2)}\n`);
}

function buildDefaultFileName(createdAt: string): string {
  const safeTimestamp = createdAt.replace(/[:.]/g, "-");
  return `collection-mania-${safeTimestamp}.collectbox`;
}

/**
 * Exports full local database snapshot and original photos into a `.collectbox` ZIP archive
 * with `manifest.json` and SHA-256 `integrity/checksums.json` (Spec v1.2 §11, ARCHITECTURE.md §7).
 */
export async function exportCollectbox(
  deps: BackupServiceDeps,
  options: ExportCollectboxOptions = {}
): Promise<ExportCollectboxResult> {
  const { repos, blobStore } = deps;
  const now = options.now ?? new Date().toISOString();
  const appVersion = options.appVersion ?? "0.1.0";
  const deviceId = options.deviceId ?? createId();
  const includesOriginals = options.includesOriginals ?? true;
  const includesThumbnailsOption = options.includesThumbnails ?? true;
  const includesDeleted = options.includesDeleted ?? true;
  const recordHistory = options.recordHistory ?? true;
  const fileName = options.fileName ?? buildDefaultFileName(now);

  await repos.initialize();
  const schemaVersion = await repos.getSchemaVersion();
  const snapshot = await repos.exportSnapshot({
    includeDeleted: includesDeleted
  });

  const mediaBlobs = new Map<string, Uint8Array>();
  const thumbnailBlobs = new Map<string, Uint8Array>();
  const availableStorageKeys = new Set<string>();

  if (includesOriginals) {
    for (const media of snapshot.media) {
      const storageKey = storageKeySchema.parse(media.storageKey);
      const blob = await blobStore.get(storageKey);

      if (!blob) {
        // Active media MUST never be silently omitted from backup (Spec §11.2)
        if (!media.deletedAt) {
          throw new BackupError(
            "MISSING_MEDIA_BLOB",
            `Cannot export backup: missing original blob for active media '${media.id}' (${storageKey})`
          );
        }
        continue;
      }

      const bytes = await toUint8Array(blob);
      const actualSha256 = await computeSha256(bytes);
      if (actualSha256 !== media.sha256.toLowerCase()) {
        throw new BackupError(
          "MEDIA_SHA256_MISMATCH",
          `Cannot export backup: SHA-256 mismatch for media '${media.id}' (${storageKey})`
        );
      }

      mediaBlobs.set(storageKey, bytes);
      availableStorageKeys.add(storageKey);
    }
  }

  if (includesThumbnailsOption) {
    for (const media of snapshot.media) {
      const storageKey = storageKeySchema.parse(media.storageKey);
      // When includesOriginals is true, never export an orphan thumbnail without its original
      if (includesOriginals && !mediaBlobs.has(storageKey)) {
        continue;
      }
      const thumbnailKey = buildThumbnailStorageKey(storageKey);
      const thumbBlob = await blobStore.get(thumbnailKey);
      if (!thumbBlob) {
        // Missing thumbnails are rebuildable and must never fail backup export
        continue;
      }
      thumbnailBlobs.set(storageKey, await toUint8Array(thumbBlob));
    }
  }

  const includesThumbnails =
    includesThumbnailsOption && thumbnailBlobs.size > 0;

  const preExportReport = validateDatabaseSnapshot(
    snapshot,
    includesOriginals ? { availableStorageKeys } : undefined
  );
  if (!preExportReport.ok) {
    const details = preExportReport.issues.map((i) => i.message).join("; ");
    throw new BackupError(
      "INTEGRITY_FAILED",
      `Database integrity check failed before export: ${details}`,
      preExportReport.issues
    );
  }

  const manifest: BackupManifest = backupManifestSchema.parse({
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion,
    appVersion,
    createdAt: now,
    deviceId,
    includesOriginals,
    includesThumbnails,
    includesDeleted,
    counts: {
      collections: snapshot.collections.length,
      entries: snapshot.collectionEntries.length,
      places: snapshot.places.length,
      visits: snapshot.visits.length,
      media: snapshot.media.length
    }
  });

  const archiveEntries = new Map<string, Uint8Array>();
  archiveEntries.set(COLLECTBOX_MANIFEST_PATH, encodeJson(manifest));

  const tableKeys = Object.keys(COLLECTBOX_TABLE_PATHS) as Array<
    keyof DatabaseSnapshot
  >;
  for (const tableKey of tableKeys) {
    const path = COLLECTBOX_TABLE_PATHS[tableKey];
    archiveEntries.set(path, encodeJson(snapshot[tableKey]));
  }

  for (const [storageKey, bytes] of mediaBlobs.entries()) {
    archiveEntries.set(`${COLLECTBOX_ORIGINALS_PREFIX}${storageKey}`, bytes);
  }
  for (const [storageKey, bytes] of thumbnailBlobs.entries()) {
    archiveEntries.set(`${COLLECTBOX_THUMBNAILS_PREFIX}${storageKey}`, bytes);
  }

  const checksumFiles: Record<string, string> = {};
  const sortedPaths = [...archiveEntries.keys()].sort();
  for (const path of sortedPaths) {
    const content = archiveEntries.get(path)!;
    checksumFiles[path] = await computeSha256(content);
  }

  const checksums: ChecksumsFile = {
    algorithm: "sha256",
    files: checksumFiles
  };

  const zip = new JSZip();
  for (const path of sortedPaths) {
    zip.file(path, archiveEntries.get(path)!);
  }
  zip.file(COLLECTBOX_CHECKSUMS_PATH, encodeJson(checksums));

  const bytes = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 }
  });

  const blobCopy = new Uint8Array(bytes.byteLength);
  blobCopy.set(bytes);
  const blob = new Blob([blobCopy], { type: "application/zip" });

  if (recordHistory) {
    await repos.runTransaction(async () => {
      await repos.backupHistory.create({
        id: createId(),
        kind: "export",
        formatVersion: BACKUP_FORMAT_VERSION,
        schemaVersion,
        fileName,
        itemCounts: manifest.counts,
        createdAt: now,
        updatedAt: now
      });
      await repos.settings.update({ lastBackupAt: now }, now);
    });
  }

  return {
    bytes,
    blob,
    manifest,
    checksums,
    fileName
  };
}
