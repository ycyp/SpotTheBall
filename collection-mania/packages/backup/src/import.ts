import JSZip from "jszip";
import {
  BACKUP_FORMAT_VERSION,
  SCHEMA_VERSION,
  backupManifestSchema,
  createId,
  storageKeySchema,
  type BackupManifest
} from "@collection-mania/core";
import {
  checkBackupSchemaCompatibility,
  validateDatabaseSnapshot,
  type DatabaseSnapshot
} from "@collection-mania/database";
import {
  buildThumbnailStorageKey,
  computeSha256,
  isThumbnailStorageKey,
  toUint8Array,
  type BinaryInput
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
  type ExtractedBlobAsset,
  type ExtractedThumbnailAsset,
  type ImportCollectboxOptions,
  type ImportCollectboxResult,
  type InspectCollectboxOptions,
  type InspectedCollectbox
} from "./types.js";

const textDecoder = new TextDecoder("utf-8", { fatal: true });

function detectThumbnailMimeType(bytes: Uint8Array, fallback?: string): string {
  if (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return "image/gif";
  }
  if (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  return fallback ?? "image/jpeg";
}

function parseJsonBytes<T>(
  bytes: Uint8Array,
  path: string,
  errorCode: "INVALID_MANIFEST" | "INVALID_CHECKSUMS" | "INVALID_TABLE_JSON"
): T {
  try {
    const text = textDecoder.decode(bytes);
    return JSON.parse(text) as T;
  } catch (error) {
    throw new BackupError(
      errorCode,
      `Failed to parse JSON for '${path}': ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function validateChecksumsShape(raw: unknown): ChecksumsFile {
  if (
    !raw ||
    typeof raw !== "object" ||
    (raw as { algorithm?: unknown }).algorithm !== "sha256" ||
    typeof (raw as { files?: unknown }).files !== "object" ||
    (raw as { files?: unknown }).files === null ||
    Array.isArray((raw as { files?: unknown }).files)
  ) {
    throw new BackupError(
      "INVALID_CHECKSUMS",
      "integrity/checksums.json must contain algorithm='sha256' and a files map"
    );
  }

  const files: Record<string, string> = {};
  for (const [key, value] of Object.entries(
    (raw as { files: Record<string, unknown> }).files
  )) {
    if (typeof value !== "string" || !/^[0-9a-f]{64}$/i.test(value)) {
      throw new BackupError(
        "INVALID_CHECKSUMS",
        `Invalid SHA-256 entry for '${key}' in integrity/checksums.json`
      );
    }
    files[key] = value.toLowerCase();
  }

  return {
    algorithm: "sha256",
    files
  };
}

/**
 * Unpacks and fully verifies a `.collectbox` archive without modifying local DB or BlobStore:
 * 1. Unzip & validate `manifest.json`
 * 2. Check `formatVersion` and `schemaVersion` compatibility (reject newer AND unsupported older)
 * 3. Verify `integrity/checksums.json` SHA-256 for every file in the archive
 * 4. Parse all table JSON files & verify `manifest.counts`
 * 5. Extract `media/originals/{storageKey}` (never `originalPath`) & verify `media.sha256`
 * 6. Run `validateDatabaseSnapshot` (FKs, EntryStatus != "visited", storageKey, appSettings=1, blobs)
 */
export async function inspectCollectbox(
  input: BinaryInput,
  options: InspectCollectboxOptions = {}
): Promise<InspectedCollectbox> {
  const appSchemaVersion = options.appSchemaVersion ?? SCHEMA_VERSION;
  const archiveBytes = await toUint8Array(input);

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(archiveBytes);
  } catch (error) {
    throw new BackupError(
      "INVALID_ARCHIVE",
      `Invalid .collectbox ZIP archive: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  // 1. Read & verify checksums first alongside manifest so tampered manifests are caught cleanly
  const manifestEntry = zip.file(COLLECTBOX_MANIFEST_PATH);
  if (!manifestEntry) {
    throw new BackupError(
      "INVALID_MANIFEST",
      `Missing required file '${COLLECTBOX_MANIFEST_PATH}'`
    );
  }
  const manifestBytes = await manifestEntry.async("uint8array");
  const rawManifest = parseJsonBytes<unknown>(
    manifestBytes,
    COLLECTBOX_MANIFEST_PATH,
    "INVALID_MANIFEST"
  );
  const parsedManifest = backupManifestSchema.safeParse(rawManifest);
  if (!parsedManifest.success) {
    throw new BackupError(
      "INVALID_MANIFEST",
      `Invalid manifest.json: ${parsedManifest.error.issues.map((i) => i.message).join("; ")}`
    );
  }
  const manifest: BackupManifest = parsedManifest.data;

  if (manifest.formatVersion > BACKUP_FORMAT_VERSION) {
    throw new BackupError(
      "UNSUPPORTED_FORMAT_VERSION",
      `Backup formatVersion ${manifest.formatVersion} is newer than supported version ${BACKUP_FORMAT_VERSION}`
    );
  }

  // 2. Check schemaVersion compatibility (DATABASE_SCHEMA.md §7)
  const compat = checkBackupSchemaCompatibility(
    manifest.schemaVersion,
    appSchemaVersion
  );
  if (!compat.compatible) {
    if (compat.reason === "newer_schema_unsupported") {
      throw new BackupError(
        "NEWER_SCHEMA_UNSUPPORTED",
        `Backup schemaVersion ${manifest.schemaVersion} is newer than app schemaVersion ${appSchemaVersion}; please update the app before restoring.`
      );
    }
    if (compat.reason === "older_schema_migration_unavailable") {
      throw new BackupError(
        "OLDER_SCHEMA_UNSUPPORTED",
        `Backup schemaVersion ${manifest.schemaVersion} is older than app schemaVersion ${appSchemaVersion}; migration is not supported in Phase 1.`
      );
    }
    throw new BackupError(
      "INVALID_SCHEMA_VERSION",
      `Invalid backup schemaVersion: ${manifest.schemaVersion}`
    );
  }

  // 3. Verify integrity/checksums.json (SHA-256 of every file in archive)
  const checksumsEntry = zip.file(COLLECTBOX_CHECKSUMS_PATH);
  if (!checksumsEntry) {
    throw new BackupError(
      "MISSING_CHECKSUMS",
      `Missing required file '${COLLECTBOX_CHECKSUMS_PATH}'`
    );
  }
  const checksumsBytes = await checksumsEntry.async("uint8array");
  const checksums = validateChecksumsShape(
    parseJsonBytes<unknown>(
      checksumsBytes,
      COLLECTBOX_CHECKSUMS_PATH,
      "INVALID_CHECKSUMS"
    )
  );

  const actualArchiveFiles = new Set<string>();
  zip.forEach((relativePath, file) => {
    if (!file.dir && relativePath !== COLLECTBOX_CHECKSUMS_PATH) {
      actualArchiveFiles.add(relativePath);
    }
  });

  // Every non-checksum file in ZIP must be covered by checksums.json
  for (const actualPath of actualArchiveFiles) {
    if (!(actualPath in checksums.files)) {
      throw new BackupError(
        "UNEXPECTED_ARCHIVE_FILE",
        `File '${actualPath}' is present in archive but missing from ${COLLECTBOX_CHECKSUMS_PATH}`
      );
    }
  }

  // Verify every listed checksum matches actual file bytes
  const fileBytesMap = new Map<string, Uint8Array>();
  for (const [path, expectedHash] of Object.entries(checksums.files)) {
    const file = zip.file(path);
    if (!file || file.dir) {
      throw new BackupError(
        "MISSING_ARCHIVE_FILE",
        `File '${path}' listed in ${COLLECTBOX_CHECKSUMS_PATH} is missing from archive`
      );
    }
    const bytes = await file.async("uint8array");
    const actualHash = await computeSha256(bytes);
    if (actualHash !== expectedHash) {
      throw new BackupError(
        "CHECKSUM_MISMATCH",
        `SHA-256 checksum mismatch for '${path}' (expected ${expectedHash}, got ${actualHash})`
      );
    }
    fileBytesMap.set(path, bytes);
  }

  // 4. Parse all DatabaseSnapshot JSON table files
  const snapshotDraft: Partial<DatabaseSnapshot> = {};
  const tableKeys = Object.keys(COLLECTBOX_TABLE_PATHS) as Array<
    keyof DatabaseSnapshot
  >;
  for (const tableKey of tableKeys) {
    const path = COLLECTBOX_TABLE_PATHS[tableKey];
    const bytes = fileBytesMap.get(path);
    if (!bytes) {
      throw new BackupError(
        "MISSING_ARCHIVE_FILE",
        `Missing required backup table file '${path}'`
      );
    }
    const parsed = parseJsonBytes<unknown>(bytes, path, "INVALID_TABLE_JSON");
    if (!Array.isArray(parsed)) {
      throw new BackupError(
        "INVALID_TABLE_JSON",
        `Table file '${path}' must contain a JSON array`
      );
    }
    (snapshotDraft as Record<string, unknown>)[tableKey] = parsed;
  }

  const snapshot = snapshotDraft as DatabaseSnapshot;

  // Verify manifest counts match actual table counts
  const actualCounts = {
    collections: snapshot.collections.length,
    entries: snapshot.collectionEntries.length,
    places: snapshot.places.length,
    visits: snapshot.visits.length,
    media: snapshot.media.length
  };
  for (const key of Object.keys(actualCounts) as Array<
    keyof typeof actualCounts
  >) {
    if (manifest.counts[key] !== actualCounts[key]) {
      throw new BackupError(
        "MANIFEST_COUNT_MISMATCH",
        `Manifest count mismatch for '${key}': manifest=${manifest.counts[key]}, actual=${actualCounts[key]}`
      );
    }
  }

  // 5. Extract original media blobs strictly by storageKey (never originalPath)
  //    and optional thumbnails separately (NEVER mixed into `blobs` or `availableStorageKeys`,
  //    and NEVER checked against `media.sha256`).
  const mediaByStorageKey = new Map(
    snapshot.media.map((m) => [m.storageKey, m])
  );
  const blobs = new Map<string, ExtractedBlobAsset>();
  const thumbnails = new Map<string, ExtractedThumbnailAsset>();
  const availableStorageKeys = new Set<string>();

  for (const [path, bytes] of fileBytesMap.entries()) {
    if (path.startsWith(COLLECTBOX_ORIGINALS_PREFIX)) {
      const storageKey = path.slice(COLLECTBOX_ORIGINALS_PREFIX.length);
      const parsedKey = storageKeySchema.safeParse(storageKey);
      if (!parsedKey.success || isThumbnailStorageKey(storageKey)) {
        throw new BackupError(
          "INVALID_STORAGE_KEY",
          `Invalid storageKey '${storageKey}' in archive path '${path}'`
        );
      }

      const mediaRow = mediaByStorageKey.get(storageKey);
      const actualSha256 =
        checksums.files[path] ?? (await computeSha256(bytes));
      if (mediaRow && actualSha256 !== mediaRow.sha256.toLowerCase()) {
        throw new BackupError(
          "MEDIA_SHA256_MISMATCH",
          `Media blob SHA-256 mismatch for '${storageKey}' (media.sha256=${mediaRow.sha256}, blob=${actualSha256})`
        );
      }

      blobs.set(storageKey, {
        storageKey,
        bytes,
        mimeType: mediaRow?.mimeType ?? "application/octet-stream",
        sha256: actualSha256
      });
      availableStorageKeys.add(storageKey);
      continue;
    }

    if (path.startsWith(COLLECTBOX_THUMBNAILS_PREFIX)) {
      const originalStorageKey = path.slice(COLLECTBOX_THUMBNAILS_PREFIX.length);
      let thumbnailKey: string;
      try {
        thumbnailKey = buildThumbnailStorageKey(originalStorageKey);
      } catch {
        throw new BackupError(
          "INVALID_STORAGE_KEY",
          `Invalid thumbnail storageKey '${originalStorageKey}' in archive path '${path}'`
        );
      }

      const mediaRow = mediaByStorageKey.get(originalStorageKey);
      const actualSha256 =
        checksums.files[path] ?? (await computeSha256(bytes));
      thumbnails.set(originalStorageKey, {
        originalStorageKey,
        thumbnailKey,
        bytes,
        mimeType: detectThumbnailMimeType(bytes, mediaRow?.mimeType),
        sha256: actualSha256
      });
    }
  }

  // 6. Validate full relational & domain integrity (FKs, status != "visited", appSettings=1, blobs)
  const integrity = validateDatabaseSnapshot(
    snapshot,
    manifest.includesOriginals ? { availableStorageKeys } : undefined
  );
  if (!integrity.ok) {
    const details = integrity.issues.map((i) => i.message).join("; ");
    throw new BackupError(
      "INTEGRITY_FAILED",
      `Backup integrity validation failed: ${details}`,
      integrity.issues
    );
  }

  return {
    manifest,
    checksums,
    snapshot,
    blobs,
    thumbnails,
    integrity
  };
}

/**
 * Phase 1 full-replace restore (no merge; merge is Phase 3):
 * - Verifies archive completely BEFORE touching local DB or BlobStore.
 * - Replaces all DB rows atomically via `repos.replaceAllData`.
 * - Replaces BlobStore originals strictly by `storageKey` (never `originalPath`),
 *   then restores optional thumbnails into `thumbnails/{storageKey}`.
 * - Runs post-restore `repos.checkIntegrity` (reconciles `derivedVisitedByEntryId` without mutating `Entry.status`).
 *
 * Caller (UI layer) is responsible for warning the user before invoking full replace.
 */
export async function importCollectboxReplace(
  deps: BackupServiceDeps,
  input: BinaryInput,
  options: ImportCollectboxOptions = {}
): Promise<ImportCollectboxResult> {
  const { repos, blobStore } = deps;
  const now = options.now ?? new Date().toISOString();
  const recordHistory = options.recordHistory ?? true;

  await repos.initialize();
  const appSchemaVersion = await repos.getSchemaVersion();

  // Fail-fast full verification BEFORE modifying local DB or BlobStore
  const inspected = await inspectCollectbox(input, { appSchemaVersion });

  // Atomic DB full replace (validates every row via Zod inside DexieRepositories)
  await repos.replaceAllData(inspected.snapshot);

  // Replace BlobStore: restore authoritative originals first, then optional thumbnails
  await blobStore.clear();
  for (const asset of inspected.blobs.values()) {
    await blobStore.put(asset.storageKey, asset.bytes, asset.mimeType);
  }
  let restoredThumbnailCount = 0;
  for (const thumb of inspected.thumbnails.values()) {
    if (
      inspected.manifest.includesOriginals &&
      !inspected.blobs.has(thumb.originalStorageKey)
    ) {
      continue;
    }
    await blobStore.put(thumb.thumbnailKey, thumb.bytes, thumb.mimeType);
    restoredThumbnailCount += 1;
  }

  // Post-restore integrity & reconcile check (derivedVisitedByEntryId never written back to Entry.status)
  const availableStorageKeys = new Set(
    (await blobStore.listKeys()).filter((key) => !isThumbnailStorageKey(key))
  );
  const postRestoreIntegrity = await repos.checkIntegrity(
    inspected.manifest.includesOriginals ? { availableStorageKeys } : undefined
  );
  if (!postRestoreIntegrity.ok) {
    const details = postRestoreIntegrity.issues
      .map((i) => i.message)
      .join("; ");
    throw new BackupError(
      "INTEGRITY_FAILED",
      `Post-restore integrity check failed: ${details}`,
      postRestoreIntegrity.issues
    );
  }

  if (recordHistory) {
    await repos.backupHistory.create({
      id: createId(),
      kind: "import",
      formatVersion: inspected.manifest.formatVersion,
      schemaVersion: inspected.manifest.schemaVersion,
      fileName: options.fileName,
      itemCounts: inspected.manifest.counts,
      createdAt: now,
      updatedAt: now
    });
  }

  return {
    manifest: inspected.manifest,
    integrity: postRestoreIntegrity,
    restoredBlobCount: inspected.blobs.size,
    restoredThumbnailCount
  };
}
