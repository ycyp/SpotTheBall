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
  TranslationOwnerType,
  UUID,
  Visit,
  VisitMedia
} from "@collection-mania/core";

export interface ListOptions {
  /** Defaults to false (excludes rows where deletedAt is set). */
  includeDeleted?: boolean;
}

export interface CrudRepository<T extends { id: UUID; deletedAt?: ISODateTime }> {
  getById(id: UUID, options?: ListOptions): Promise<T | undefined>;
  list(options?: ListOptions): Promise<T[]>;
  create(entity: T): Promise<T>;
  update(entity: T): Promise<T>;
  softDelete(id: UUID, deletedAt?: ISODateTime): Promise<boolean>;
}

export interface CollectionRepository extends CrudRepository<Collection> {
  listByTemplateId(
    templateId: string,
    options?: ListOptions
  ): Promise<Collection[]>;
}

export interface CollectionEntryRepository
  extends CrudRepository<CollectionEntry> {
  listByCollection(
    collectionId: UUID,
    options?: ListOptions
  ): Promise<CollectionEntry[]>;
  listByPlace(
    placeId: UUID,
    options?: ListOptions
  ): Promise<CollectionEntry[]>;
  listByTemplateEntryId(
    templateEntryId: string,
    options?: ListOptions
  ): Promise<CollectionEntry[]>;
}

export interface PlaceRepository extends CrudRepository<Place> {
  listByCountry(countryCode: string, options?: ListOptions): Promise<Place[]>;
}

export interface VisitRepository extends CrudRepository<Visit> {
  listByEntry(entryId: UUID, options?: ListOptions): Promise<Visit[]>;
  listActiveByEntry(entryId: UUID): Promise<Visit[]>;
  isEntryVisited(entryId: UUID): Promise<boolean>;
}

export interface MediaRefCounts {
  total: number;
  entryMedia: number;
  visitMedia: number;
  collectionCovers: number;
}

export interface MediaDeleteResult {
  deleted: boolean;
  remainingRefs: number;
}

export interface MediaRepository extends CrudRepository<Media> {
  getByStorageKey(
    storageKey: string,
    options?: ListOptions
  ): Promise<Media | undefined>;
  listBySha256(sha256: string, options?: ListOptions): Promise<Media[]>;
  countActiveRefs(mediaId: UUID): Promise<MediaRefCounts>;
  softDeleteIfUnreferenced(
    mediaId: UUID,
    deletedAt?: ISODateTime
  ): Promise<MediaDeleteResult>;
}

export interface EntryMediaRepository {
  getById(id: UUID, options?: ListOptions): Promise<EntryMedia | undefined>;
  list(options?: ListOptions): Promise<EntryMedia[]>;
  listByEntry(entryId: UUID, options?: ListOptions): Promise<EntryMedia[]>;
  listByMedia(mediaId: UUID, options?: ListOptions): Promise<EntryMedia[]>;
  link(entryMedia: EntryMedia): Promise<EntryMedia>;
  softDelete(id: UUID, deletedAt?: ISODateTime): Promise<boolean>;
  softDeleteByEntry(entryId: UUID, deletedAt?: ISODateTime): Promise<number>;
  /**
   * Counts all active (deletedAt == null) references to mediaId across
   * entry_media, visit_media, and collections.cover_media_id.
   */
  countRefs(mediaId: UUID): Promise<number>;
}

export interface VisitMediaRepository {
  getById(id: UUID, options?: ListOptions): Promise<VisitMedia | undefined>;
  list(options?: ListOptions): Promise<VisitMedia[]>;
  listByVisit(visitId: UUID, options?: ListOptions): Promise<VisitMedia[]>;
  listByMedia(mediaId: UUID, options?: ListOptions): Promise<VisitMedia[]>;
  link(visitMedia: VisitMedia): Promise<VisitMedia>;
  softDelete(id: UUID, deletedAt?: ISODateTime): Promise<boolean>;
  softDeleteByVisit(visitId: UUID, deletedAt?: ISODateTime): Promise<number>;
}

export interface CategoryRepository extends CrudRepository<Category> {}

export interface TagRepository extends CrudRepository<Tag> {}

export interface EntryTagRepository {
  list(options?: ListOptions): Promise<EntryTag[]>;
  listByEntry(entryId: UUID, options?: ListOptions): Promise<EntryTag[]>;
  link(entryTag: EntryTag): Promise<EntryTag>;
  softDelete(id: UUID, deletedAt?: ISODateTime): Promise<boolean>;
  softDeleteByEntry(entryId: UUID, deletedAt?: ISODateTime): Promise<number>;
}

export interface CustomFieldRepository extends CrudRepository<CustomField> {
  listByCollection(
    collectionId: UUID,
    options?: ListOptions
  ): Promise<CustomField[]>;
}

export interface FieldValueRepository {
  list(options?: ListOptions): Promise<FieldValue[]>;
  listByEntry(entryId: UUID, options?: ListOptions): Promise<FieldValue[]>;
  upsert(fieldValue: FieldValue): Promise<FieldValue>;
  softDelete(id: UUID, deletedAt?: ISODateTime): Promise<boolean>;
  softDeleteByEntry(entryId: UUID, deletedAt?: ISODateTime): Promise<number>;
}

export interface TranslationRepository {
  list(options?: ListOptions): Promise<Translation[]>;
  listByOwner(
    ownerType: TranslationOwnerType,
    ownerId: string,
    options?: ListOptions
  ): Promise<Translation[]>;
  upsert(translation: Translation): Promise<Translation>;
  softDelete(id: UUID, deletedAt?: ISODateTime): Promise<boolean>;
}

export interface CatalogTemplateRepository {
  list(options?: ListOptions): Promise<CatalogTemplate[]>;
  getByTemplateVersion(
    templateId: string,
    templateVersion: string,
    options?: ListOptions
  ): Promise<CatalogTemplate | undefined>;
  upsert(template: CatalogTemplate): Promise<CatalogTemplate>;
  listEntries(
    templateId: string,
    templateVersion: string,
    options?: ListOptions
  ): Promise<CatalogTemplateEntry[]>;
  upsertEntries(entries: readonly CatalogTemplateEntry[]): Promise<void>;
}

export interface BackupHistoryRepository {
  list(options?: ListOptions): Promise<BackupHistory[]>;
  create(record: BackupHistory): Promise<BackupHistory>;
}

export interface AppSettingsRepository {
  get(): Promise<AppSettings>;
  update(
    patch: Partial<Omit<AppSettings, "id" | "createdAt">>,
    updatedAt?: ISODateTime
  ): Promise<AppSettings>;
}

export interface SchemaMigrationRecord {
  version: number;
  appliedAt: ISODateTime;
}

export interface SchemaCompatibilityResult {
  compatible: boolean;
  appSchemaVersion: number;
  backupSchemaVersion: number;
  reason?:
    | "newer_schema_unsupported"
    | "older_schema_migration_unavailable"
    | "invalid_schema_version";
}

export interface DatabaseSnapshot {
  appSettings: AppSettings[];
  collections: Collection[];
  places: Place[];
  collectionEntries: CollectionEntry[];
  visits: Visit[];
  media: Media[];
  entryMedia: EntryMedia[];
  visitMedia: VisitMedia[];
  categories: Category[];
  tags: Tag[];
  entryTags: EntryTag[];
  customFields: CustomField[];
  fieldValues: FieldValue[];
  translations: Translation[];
  catalogTemplates: CatalogTemplate[];
  catalogTemplateEntries: CatalogTemplateEntry[];
  backupHistory: BackupHistory[];
}

export type IntegrityIssueCode =
  | "INVALID_APP_SETTINGS_COUNT"
  | "INVALID_ENTRY_STATUS"
  | "MISSING_FOREIGN_KEY"
  | "ACTIVE_LINK_TO_DELETED_MEDIA"
  | "DUPLICATE_STORAGE_KEY"
  | "INVALID_STORAGE_KEY"
  | "MISSING_MEDIA_BLOB";

export interface IntegrityIssue {
  code: IntegrityIssueCode;
  table: string;
  recordId?: string;
  message: string;
}

export interface IntegrityCheckOptions {
  /**
   * Optional set of available storageKeys (e.g. from BlobStore or .collectbox originals)
   * used to verify every active media record resolves to an existing binary asset.
   */
  availableStorageKeys?: ReadonlySet<string>;
}

export interface IntegrityReport {
  ok: boolean;
  issues: IntegrityIssue[];
  /** Derived visited state per entryId (never written back to entry.status). */
  derivedVisitedByEntryId: Record<UUID, boolean>;
}

export interface Repositories {
  collections: CollectionRepository;
  entries: CollectionEntryRepository;
  places: PlaceRepository;
  visits: VisitRepository;
  media: MediaRepository;
  entryMedia: EntryMediaRepository;
  visitMedia: VisitMediaRepository;
  categories: CategoryRepository;
  tags: TagRepository;
  entryTags: EntryTagRepository;
  customFields: CustomFieldRepository;
  fieldValues: FieldValueRepository;
  translations: TranslationRepository;
  catalogTemplates: CatalogTemplateRepository;
  backupHistory: BackupHistoryRepository;
  settings: AppSettingsRepository;

  initialize(): Promise<void>;
  getSchemaVersion(): Promise<number>;
  runTransaction<T>(fn: () => Promise<T>): Promise<T>;
  exportSnapshot(options?: ListOptions): Promise<DatabaseSnapshot>;
  replaceAllData(snapshot: DatabaseSnapshot): Promise<void>;
  checkIntegrity(options?: IntegrityCheckOptions): Promise<IntegrityReport>;
  close(): Promise<void>;
}
