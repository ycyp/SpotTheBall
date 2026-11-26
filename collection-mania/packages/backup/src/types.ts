import type {
  BackupManifest,
  ISODateTime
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
  | "INTEGRITY_FAILED";

export class BackupError extends Error {
  readonly code: BackupErrorCode;
  readonly issues?: IntegrityIssue[];

  constructor(
    code: BackupErrorCode,
    message: string,
    issues?: IntegrityIssue[]
  ) {
    super(message);
    this.name = "BackupError";
    this.code = code;
    if (issues !== undefined) {
      this.issues = issues;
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

export interface InspectCollectboxOptions {
  appSchemaVersion?: number;
}

export interface InspectedCollectbox {
  manifest: BackupManifest;
  checksums: ChecksumsFile;
  snapshot: DatabaseSnapshot;
  blobs: Map<string, ExtractedBlobAsset>;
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
}
