import {
  createId,
  mergeById,
  storageKeySchema,
  type Media,
  type MergeableRow,
  type MultiTableMergeConflict,
  type MultiTableMergeResult,
  type TableMergeResult
} from "@collection-mania/core";
import {
  validateDatabaseSnapshot,
  type DatabaseSnapshot
} from "@collection-mania/database";
import {
  buildThumbnailStorageKey,
  isThumbnailStorageKey,
  type BinaryInput
} from "@collection-mania/media";
import { inspectCollectbox } from "./import.js";
import {
  BackupError,
  COLLECTBOX_TABLE_PATHS,
  type BackupServiceDeps,
  type ExtractedBlobAsset,
  type ExtractedThumbnailAsset,
  type MergeCollectboxOptions,
  type MergeCollectboxPreviewResult,
  type MergeCollectboxResult,
  type MergeConflictChoice,
  type MergeConflictResolution,
  type SnapshotTableMap
} from "./types.js";

/**
 * Phase 3 read-only merge preview (Spec v1.2 §11.2, ARCHITECTURE.md §7):
 * - Runs full `inspectCollectbox` (ZIP, manifest, schemaVersion, SHA-256 checksums, snapshot integrity).
 * - Exports local snapshot including soft-deleted tombstones (`includeDeleted: true`).
 * - Runs `@collection-mania/core` `mergeById` across all tables of `DatabaseSnapshot`.
 * - NEVER writes to DB or BlobStore.
 */
export async function importCollectboxMergePreview(
  deps: BackupServiceDeps,
  input: BinaryInput
): Promise<MergeCollectboxPreviewResult> {
  const { repos } = deps;

  await repos.initialize();
  const appSchemaVersion = await repos.getSchemaVersion();

  const inspected = await inspectCollectbox(input, { appSchemaVersion });
  const localSnapshot = await repos.exportSnapshot({ includeDeleted: true });
  const localMap: SnapshotTableMap = { ...localSnapshot };
  const incomingMap: SnapshotTableMap = { ...inspected.snapshot };
  const merge = mergeById(localMap, incomingMap);

  return {
    manifest: inspected.manifest,
    inspected,
    merge,
    conflicts: merge.conflicts,
    hasConflicts: merge.hasConflicts
  };
}

function resolutionKey(table: string, id: string): string {
  return `${table}::${id}`;
}

function buildResolutionMap(
  resolutions?: readonly MergeConflictResolution[]
): Map<string, MergeConflictChoice> {
  const map = new Map<string, MergeConflictChoice>();
  if (!resolutions) {
    return map;
  }

  for (const item of resolutions) {
    if (item.choice !== "local" && item.choice !== "incoming") {
      throw new BackupError(
        "MERGE_CONFLICTS",
        `Invalid resolution choice '${String(item.choice)}' for ${item.table}:${item.id}`
      );
    }
    const key = resolutionKey(item.table, item.id);
    const existing = map.get(key);
    if (existing !== undefined && existing !== item.choice) {
      throw new BackupError(
        "MERGE_CONFLICTS",
        `Conflicting duplicate resolutions for ${item.table}:${item.id}`
      );
    }
    map.set(key, item.choice);
  }

  return map;
}

function applyResolutionsToMerge(
  baseMerge: MultiTableMergeResult<SnapshotTableMap>,
  resolutionMap: Map<string, MergeConflictChoice>
): {
  resolvedMerge: MultiTableMergeResult<SnapshotTableMap>;
  unresolvedConflicts: MultiTableMergeConflict[];
  resolvedConflictCount: number;
} {
  const tableKeys = Object.keys(COLLECTBOX_TABLE_PATHS) as Array<
    keyof SnapshotTableMap
  >;

  const tables = {} as MultiTableMergeResult<SnapshotTableMap>["tables"];
  const unresolvedConflicts: MultiTableMergeConflict[] = [];
  let resolvedConflictCount = 0;

  let keptCount = 0;
  let insertedCount = 0;
  let takenIncomingCount = 0;

  for (const key of tableKeys) {
    const baseTable = baseMerge.tables[key] as TableMergeResult<MergeableRow>;
    const kept = [...baseTable.kept];
    const inserted = [...baseTable.inserted];
    const takenIncoming = [...baseTable.takenIncoming];
    const remainingConflicts: TableMergeResult<MergeableRow>["conflicts"] = [];

    for (const conflict of baseTable.conflicts) {
      const choice = resolutionMap.get(resolutionKey(String(key), conflict.id));
      if (choice === "local") {
        kept.push(conflict.local);
        resolvedConflictCount += 1;
      } else if (choice === "incoming") {
        takenIncoming.push(conflict.incoming);
        resolvedConflictCount += 1;
      } else {
        remainingConflicts.push(conflict);
        unresolvedConflicts.push({
          table: String(key),
          id: conflict.id,
          local: conflict.local,
          incoming: conflict.incoming,
          reason: conflict.reason
        });
      }
    }

    keptCount += kept.length;
    insertedCount += inserted.length;
    takenIncomingCount += takenIncoming.length;

    (tables as Record<string, TableMergeResult<MergeableRow>>)[String(key)] = {
      kept,
      inserted,
      takenIncoming,
      conflicts: remainingConflicts,
      decisions: baseTable.decisions
    };
  }

  return {
    resolvedMerge: {
      tables,
      conflicts: unresolvedConflicts,
      hasConflicts: unresolvedConflicts.length > 0,
      summary: {
        keptCount,
        insertedCount,
        takenIncomingCount,
        conflictCount: unresolvedConflicts.length
      }
    },
    unresolvedConflicts,
    resolvedConflictCount
  };
}

function assembleMergedSnapshot(
  merge: MultiTableMergeResult<SnapshotTableMap>
): DatabaseSnapshot {
  const tableKeys = Object.keys(COLLECTBOX_TABLE_PATHS) as Array<
    keyof DatabaseSnapshot
  >;
  const assembled = {} as Record<string, unknown[]>;

  for (const key of tableKeys) {
    const tableResult = merge.tables[key];
    assembled[key] = [
      ...tableResult.kept,
      ...tableResult.inserted,
      ...tableResult.takenIncoming
    ];
  }

  return assembled as unknown as DatabaseSnapshot;
}

/**
 * Phase 3 UUID-based merge import (Spec v1.2 §11.2, ARCHITECTURE.md §7):
 * - Runs `importCollectboxMergePreview` first.
 * - Applies explicit `options.resolutions` to conflicted rows (choice: "local" | "incoming").
 * - If ANY conflict remains unresolved, throws `BackupError("MERGE_CONFLICTS")`
 *   with the unresolved conflict list and performs ZERO writes to DB or BlobStore.
 * - When all conflicts are resolved (or none exist):
 *   - Assembles `kept ∪ inserted ∪ takenIncoming` per table and runs `validateDatabaseSnapshot` BEFORE writing.
 *   - Writes DB atomically in a single transaction via `repos.replaceAllData(mergedSnapshot)`.
 *   - Writes ONLY `inserted` / `takenIncoming` (including user-chosen `"incoming"`) media blobs
 *     to `BlobStore` by relative `storageKey` (NEVER calls `blobStore.clear()` and NEVER overwrites
 *     `keep-local` / user-chosen `"local"` media blobs).
 *   - Runs post-merge `repos.checkIntegrity` (reconciles `derivedVisitedByEntryId` without ever writing `status="visited"`).
 */
export async function importCollectboxMerge(
  deps: BackupServiceDeps,
  input: BinaryInput,
  options: MergeCollectboxOptions = {}
): Promise<MergeCollectboxResult> {
  const { repos, blobStore } = deps;
  const now = options.now ?? new Date().toISOString();
  const recordHistory = options.recordHistory ?? true;

  const preview = await importCollectboxMergePreview(deps, input);
  const resolutionMap = buildResolutionMap(options.resolutions);
  const { resolvedMerge, unresolvedConflicts, resolvedConflictCount } =
    applyResolutionsToMerge(preview.merge, resolutionMap);

  if (unresolvedConflicts.length > 0) {
    const summary = unresolvedConflicts
      .map((c) => `${c.table}:${c.id}(${c.reason})`)
      .join(", ");
    throw new BackupError(
      "MERGE_CONFLICTS",
      `Merge aborted due to ${unresolvedConflicts.length} conflict(s): ${summary}`,
      undefined,
      unresolvedConflicts
    );
  }

  const mergedSnapshot = assembleMergedSnapshot(resolvedMerge);

  // Collect blobs ONLY for inserted or taken-incoming (incl. user-chosen incoming) media rows
  const mediaResult = resolvedMerge.tables.media;
  const keptStorageKeys = new Set(
    mediaResult.kept.map((m) => storageKeySchema.parse(m.storageKey))
  );
  const incomingMediaToWrite: Media[] = [
    ...mediaResult.inserted,
    ...mediaResult.takenIncoming
  ];
  const takenIncomingMediaIds = new Set(
    mediaResult.takenIncoming.map((m) => m.id)
  );

  const blobsToWrite: ExtractedBlobAsset[] = [];
  const thumbnailsToWrite: ExtractedThumbnailAsset[] = [];
  const staleThumbnailKeysToDelete: string[] = [];
  for (const media of incomingMediaToWrite) {
    const storageKey = storageKeySchema.parse(media.storageKey);

    // Never overwrite a blob or thumbnail owned by a kept / local-chosen media row
    if (keptStorageKeys.has(storageKey)) {
      throw new BackupError(
        "INTEGRITY_FAILED",
        `Incoming media '${media.id}' storageKey '${storageKey}' collides with kept local media`
      );
    }

    const asset = preview.inspected.blobs.get(storageKey);
    if (!asset) {
      if (preview.manifest.includesOriginals && !media.deletedAt) {
        throw new BackupError(
          "MISSING_MEDIA_BLOB",
          `Missing original blob in backup for merged media '${media.id}' (${storageKey})`
        );
      }
      continue;
    }

    if (asset.sha256.toLowerCase() !== media.sha256.toLowerCase()) {
      throw new BackupError(
        "MEDIA_SHA256_MISMATCH",
        `Media blob SHA-256 mismatch for '${storageKey}' (media.sha256=${media.sha256}, blob=${asset.sha256})`
      );
    }

    blobsToWrite.push({
      ...asset,
      mimeType: media.mimeType
    });

    const thumbAsset = preview.inspected.thumbnails.get(storageKey);
    if (thumbAsset) {
      thumbnailsToWrite.push(thumbAsset);
    } else if (takenIncomingMediaIds.has(media.id)) {
      // Original was replaced by incoming without a backup thumbnail -> clear stale local thumbnail
      // so `getThumbnailBlob` cleanly rebuilds from the new incoming original on demand.
      staleThumbnailKeysToDelete.push(buildThumbnailStorageKey(storageKey));
    }
  }

  // Validate full merged snapshot integrity BEFORE writing anything to DB or BlobStore
  const existingOriginalKeys = (await blobStore.listKeys()).filter(
    (key) => !isThumbnailStorageKey(key)
  );
  const projectedStorageKeys = new Set<string>([
    ...existingOriginalKeys,
    ...blobsToWrite.map((b) => b.storageKey)
  ]);

  const preWriteIntegrity = validateDatabaseSnapshot(
    mergedSnapshot,
    preview.manifest.includesOriginals
      ? { availableStorageKeys: projectedStorageKeys }
      : undefined
  );
  if (!preWriteIntegrity.ok) {
    const details = preWriteIntegrity.issues.map((i) => i.message).join("; ");
    throw new BackupError(
      "INTEGRITY_FAILED",
      `Merged snapshot integrity validation failed: ${details}`,
      preWriteIntegrity.issues
    );
  }

  // Atomic DB write (single transaction + Zod validation)
  await repos.replaceAllData(mergedSnapshot);

  // Additive BlobStore put ONLY for inserted / taken-incoming media (NEVER blobStore.clear())
  for (const asset of blobsToWrite) {
    await blobStore.put(asset.storageKey, asset.bytes, asset.mimeType);
  }
  for (const thumb of thumbnailsToWrite) {
    await blobStore.put(thumb.thumbnailKey, thumb.bytes, thumb.mimeType);
  }
  for (const staleThumbKey of staleThumbnailKeysToDelete) {
    await blobStore.delete(staleThumbKey);
  }

  // Post-merge integrity check & derived isVisited reconcile (never writes status="visited")
  const postAvailableKeys = new Set(
    (await blobStore.listKeys()).filter((key) => !isThumbnailStorageKey(key))
  );
  const postIntegrity = await repos.checkIntegrity(
    preview.manifest.includesOriginals
      ? { availableStorageKeys: postAvailableKeys }
      : undefined
  );
  if (!postIntegrity.ok) {
    const details = postIntegrity.issues.map((i) => i.message).join("; ");
    throw new BackupError(
      "INTEGRITY_FAILED",
      `Post-merge integrity check failed: ${details}`,
      postIntegrity.issues
    );
  }

  if (recordHistory) {
    await repos.backupHistory.create({
      id: createId(),
      kind: "import",
      formatVersion: preview.manifest.formatVersion,
      schemaVersion: preview.manifest.schemaVersion,
      fileName: options.fileName,
      itemCounts: preview.manifest.counts,
      createdAt: now,
      updatedAt: now
    });
  }

  return {
    manifest: preview.manifest,
    merge: resolvedMerge,
    integrity: postIntegrity,
    writtenBlobCount: blobsToWrite.length,
    writtenThumbnailCount: thumbnailsToWrite.length,
    resolvedConflictCount
  };
}
