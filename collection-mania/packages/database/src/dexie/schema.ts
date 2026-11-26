import Dexie, { type DexieOptions, type Table } from "dexie";
import type {
  AppSettings,
  BackupHistory,
  CatalogTemplate,
  CatalogTemplateEntry,
  Category,
  Collection,
  CollectionEntry,
  CustomField,
  EntryMedia,
  EntryTag,
  FieldValue,
  ISODateTime,
  Media,
  Place,
  Tag,
  Translation,
  UUID,
  Visit,
  VisitMedia
} from "@collection-mania/core";
import type { SchemaMigrationRecord } from "../repositories.js";

export const DEXIE_DATABASE_NAME = "collectbox";

export type DexieBool = 0 | 1;

/**
 * Per DATABASE_SCHEMA.md §4:
 * Booleans are persisted as 0 | 1 in storage rows; Repository I/O uses Domain types.
 */
export interface DexieCollectionEntryRow
  extends Omit<CollectionEntry, "isUserModified"> {
  isUserModified: DexieBool;
}

export interface DexieMediaRow extends Omit<Media, "exifStripped"> {
  exifStripped: DexieBool;
}

export interface DexieEntryMediaRow extends Omit<EntryMedia, "isCover"> {
  isCover: DexieBool;
}

/** Phase 4/5 placeholder rows (created empty in v1; no Phase 1 write flows). */
export interface AchievementRow {
  id: UUID;
  code: string;
  unlockedAt?: ISODateTime;
  payload?: Record<string, unknown>;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  deletedAt?: ISODateTime;
}

export interface CollectionShareRow {
  id: UUID;
  collectionId: UUID;
  visibility: string;
  snapshotJson?: string;
  remoteId?: string;
  revokedAt?: ISODateTime;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  deletedAt?: ISODateTime;
}

export interface AppDeviceRow {
  id: UUID;
  name?: string;
  platform?: string;
  lastSeenAt?: ISODateTime;
  syncCursor?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  deletedAt?: ISODateTime;
}

export interface SyncOperationRow {
  id: UUID;
  deviceId?: UUID;
  opType: string;
  entityType: string;
  entityId: string;
  payload?: string;
  occurredAt: ISODateTime;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  deletedAt?: ISODateTime;
}

/**
 * Exact Dexie version 1 store layout from DATABASE_SCHEMA.md §4 (22 tables).
 */
export const DEXIE_SCHEMA_V1 = {
  appSettings: "id",
  collections: "id, collectionType, deletedAt, updatedAt, templateId",
  places: "id, countryCode, deletedAt",
  collectionEntries:
    "id, collectionId, placeId, status, deletedAt, templateEntryId, [collectionId+deletedAt]",
  visits: "id, entryId, visitedAt, deletedAt, [entryId+deletedAt]",
  media: "id, storageKey, sha256, kind, deletedAt",
  entryMedia: "id, entryId, mediaId, deletedAt, [entryId+mediaId]",
  visitMedia: "id, visitId, mediaId, deletedAt",
  categories: "id, parentId, deletedAt",
  tags: "id, name, deletedAt",
  entryTags: "id, entryId, tagId, [entryId+tagId]",
  customFields: "id, collectionId, key, deletedAt",
  fieldValues: "id, entryId, fieldId, [entryId+fieldId]",
  translations: "id, [ownerType+ownerId+field+locale], locale",
  catalogTemplates: "id, [templateId+templateVersion]",
  catalogTemplateEntries:
    "id, [templateId+templateVersion+templateEntryId], templateEntryId",
  backupHistory: "id, kind, createdAt",
  achievements: "id, code",
  collectionShares: "id, collectionId",
  appDevices: "id, platform",
  syncOperations: "id, entityType, entityId, occurredAt",
  schemaMigrations: "version"
} as const;

export interface CollectboxDexieOptions extends DexieOptions {
  databaseName?: string;
}

export class CollectboxDexie extends Dexie {
  appSettings!: Table<AppSettings, string>;
  collections!: Table<Collection, UUID>;
  places!: Table<Place, UUID>;
  collectionEntries!: Table<DexieCollectionEntryRow, UUID>;
  visits!: Table<Visit, UUID>;
  media!: Table<DexieMediaRow, UUID>;
  entryMedia!: Table<DexieEntryMediaRow, UUID>;
  visitMedia!: Table<VisitMedia, UUID>;
  categories!: Table<Category, UUID>;
  tags!: Table<Tag, UUID>;
  entryTags!: Table<EntryTag, UUID>;
  customFields!: Table<CustomField, UUID>;
  fieldValues!: Table<FieldValue, UUID>;
  translations!: Table<Translation, UUID>;
  catalogTemplates!: Table<CatalogTemplate, string>;
  catalogTemplateEntries!: Table<CatalogTemplateEntry, string>;
  backupHistory!: Table<BackupHistory, UUID>;
  achievements!: Table<AchievementRow, UUID>;
  collectionShares!: Table<CollectionShareRow, UUID>;
  appDevices!: Table<AppDeviceRow, UUID>;
  syncOperations!: Table<SyncOperationRow, UUID>;
  schemaMigrations!: Table<SchemaMigrationRecord, number>;

  constructor(options: CollectboxDexieOptions = {}) {
    const { databaseName = DEXIE_DATABASE_NAME, ...dexieOptions } = options;
    super(databaseName, dexieOptions);
    this.version(1).stores(DEXIE_SCHEMA_V1);
  }
}
