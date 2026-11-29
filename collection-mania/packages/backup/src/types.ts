import type {
  BackupManifest,
  ISODateTime,
  MultiTableMergeConflict,
  MultiTableMergeResult
} from "@collection-mania/core";
import type {
  DatabaseSnapshot,
  IntegrityIssue,
  IntegrityReport,
  Repositories
} from "@collection-mania/database";
import type { BinaryInput, BlobStore } from "@collection-mania/media";

export const COLLECTBOX_MANIFEST_PATH = "manifest.json";
export const COLLECTBOX_CHECKSUMS_PATH = "integrity/checksums.json";
export const COLLECTBOX_ORIGINALS_PREFIX = "media/originals/";
export const COLLECTBOX_THUMBNAILS_PREFIX = "media/thumbnails/";

/**
 * Maps every DatabaseSnapshot table to its deterministic file path inside `.collectbox`.
 * Aligns with Spec v1.2 §11.1 & DATABASE_SCHEMA.md §3–§4.
 */
export const COLLECTBOX_TABLE_PATHS = {
  appSettings: "app_settings.json",
  collections: "collections.json",
  collectionEntries: "entries.json",
  places: "places.json",
  visits: "visits.json",
  media: "media.json",
  entryMedia: "entry_media.json",
  visitMedia: "visit_media.json",
  categories: "categories.json",
  tags: "tags.json",
  entryTags: "entry_tags.json",
  customFields: "custom_fields.json",
  fieldValues: "field_values.json",
  translations: "translations.json",
  catalogTemplates: "templates/catalog_templates.json",
  catalogTemplateEntries: "templates/catalog_template_entries.json",
  backupHistory: "backup_history.json"
} as const satisfies Record<keyof DatabaseSnapshot, string>;

export type BackupErrorCode =
  | "INVALID_ARCHIVE"
  | "INVALID_MANIFEST"
  | "UNSUPPORTED_FORMAT_VERSION"
  | "NEWER_SCHEMA_UNSUPPORTED"
  | "OLDER_SCHEMA_UNSUPPORTED"
  | "INVALID_SCHEMA_VERSION"
  | "MISSING_CHECKSUMS"
  | "INVALID_CHECKSUMS"
  | "CHECKSUM_MISMATCH"
  | "UNEXPECTED_ARCHIVE_FILE"
  | "MISSING_ARCHIVE_FILE"
  | "INVALID_TABLE_JSON"
  | "MANIFEST_COUNT_MISMATCH"
  | "INVALID_STORAGE_KEY"
  | "MISSING_MEDIA_BLOB"
  | "MEDIA_SHA256_MISMATCH"
  | "INTEGRITY_FAILED"
  | "MERGE_CONFLICTS";

export class BackupError extends Error {
  readonly code: BackupErrorCode;
  readonly issues?: IntegrityIssue[];
  readonly conflicts?: MultiTableMergeConflict[];

  constructor(
    code: BackupErrorCode,
    message: string,
    issues?: IntegrityIssue[],
    conflicts?: MultiTableMergeConflict[]
  ) {
    super(message);
    this.name = "BackupError";
    this.code = code;
    if (issues !== undefined) {
      this.issues = issues;
    }
    if (conflicts !== undefined) {
      this.conflicts = conflicts;
    }
  }
}

export interface ChecksumsFile {
  algorithm: "sha256";
  files: Record<string, string>;
}

export interface BackupServiceDeps {
  repos: Repositories;
  blobStore: BlobStore;
}

export interface ExportCollectboxOptions {
  appVersion?: string;
  deviceId?: string;
  includesOriginals?: boolean;
  /**
   * Whether to include available relative thumbnails under `media/thumbnails/{storageKey}`.
   * Defaults to true. Missing thumbnails never fail export; `manifest.includesThumbnails`
   * is true only when this option is enabled and at least one thumbnail is written.
   */
  includesThumbnails?: boolean;
  includesDeleted?: boolean;
  fileName?: string;
  now?: ISODateTime;
  /** Whether to record an "export" entry in backup_history and update lastBackupAt. Defaults to true. */
  recordHistory?: boolean;
}

export interface ExportCollectboxResult {
  bytes: Uint8Array;
  blob: Blob;
  manifest: BackupManifest;
  checksums: ChecksumsFile;
  fileName: string;
}

export interface ExtractedBlobAsset {
  storageKey: string;
  bytes: Uint8Array;
  mimeType: string;
  sha256: string;
}

export interface ExtractedThumbnailAsset {
  originalStorageKey: string;
  thumbnailKey: string;
  bytes: Uint8Array;
  mimeType: string;
  sha256: string;
}

export interface InspectCollectboxOptions {
  appSchemaVersion?: number;
}

export interface InspectedCollectbox {
  manifest: BackupManifest;
  checksums: ChecksumsFile;
  snapshot: DatabaseSnapshot;
  /** Authoritative original blobs keyed strictly by original `storageKey`. */
  blobs: Map<string, ExtractedBlobAsset>;
  /** Optional thumbnail blobs keyed by original `storageKey` (never mixed with `blobs`). */
  thumbnails: Map<string, ExtractedThumbnailAsset>;
  integrity: IntegrityReport;
}

export interface ImportCollectboxOptions {
  fileName?: string;
  now?: ISODateTime;
  /** Whether to record an "import" entry in backup_history after restore. Defaults to true. */
  recordHistory?: boolean;
}

export interface ImportCollectboxResult {
  manifest: BackupManifest;
  integrity: IntegrityReport;
  restoredBlobCount: number;
  restoredThumbnailCount: number;
}

export type SnapshotTableMap = {
  [K in keyof DatabaseSnapshot]: DatabaseSnapshot[K];
};

export interface MergeCollectboxPreviewResult {
  manifest: BackupManifest;
  inspected: InspectedCollectbox;
  merge: MultiTableMergeResult<SnapshotTableMap>;
  conflicts: MultiTableMergeConflict[];
  hasConflicts: boolean;
}

export type MergeConflictChoice = "local" | "incoming";

export interface MergeConflictResolution {
  table: string;
  id: string;
  choice: MergeConflictChoice;
}

export interface MergeCollectboxOptions {
  fileName?: string;
  now?: ISODateTime;
  /** Whether to record an "import" entry in backup_history after merge. Defaults to true. */
  recordHistory?: boolean;
  /**
   * Explicit user choices for conflicted rows.
   * Every conflict reported by preview must have a resolution before merge will apply;
   * if any conflict remains unresolved, merge aborts with MERGE_CONFLICTS and zero writes.
   */
  resolutions?: readonly MergeConflictResolution[];
}

export interface MergeCollectboxResult {
  manifest: BackupManifest;
  merge: MultiTableMergeResult<SnapshotTableMap>;
  integrity: IntegrityReport;
  writtenBlobCount: number;
  writtenThumbnailCount: number;
  resolvedConflictCount: number;
}

export interface BackupService {
  exportCollectbox(
    options?: ExportCollectboxOptions
  ): Promise<ExportCollectboxResult>;
  inspectCollectbox(
    input: BinaryInput,
    options?: InspectCollectboxOptions
  ): Promise<InspectedCollectbox>;
  importCollectboxReplace(
    input: BinaryInput,
    options?: ImportCollectboxOptions
  ): Promise<ImportCollectboxResult>;
  importCollectboxMergePreview(
    input: BinaryInput
  ): Promise<MergeCollectboxPreviewResult>;
  importCollectboxMerge(
    input: BinaryInput,
    options?: MergeCollectboxOptions
  ): Promise<MergeCollectboxResult>;
}
