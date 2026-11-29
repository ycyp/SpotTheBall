import {
  collectionEntrySchema,
  entryMediaSchema,
  mediaSchema,
  type AppSettings,
  type BackupHistory,
  type CatalogTemplate,
  type CatalogTemplateEntry,
  type Category,
  type Collection,
  type CollectionEntry,
  type CustomField,
  type EntryMedia,
  type EntryTag,
  type FieldValue,
  type Media,
  type Place,
  type Tag,
  type Translation,
  type Visit,
  type VisitMedia
} from "@collection-mania/core";
import {
  parseAppSettings,
  parseBackupHistory,
  parseCatalogTemplate,
  parseCatalogTemplateEntry,
  parseCategory,
  parseCollection,
  parseCustomField,
  parseEntryTag,
  parseFieldValue,
  parsePlace,
  parseTag,
  parseTranslation,
  parseVisit,
  parseVisitMedia
} from "../dexie/mappers.js";

export type SqliteBool = 0 | 1;

function toSqliteBool(value: boolean | undefined): SqliteBool {
  return value ? 1 : 0;
}

function fromSqliteBool(value: number | boolean | null | undefined): boolean {
  return value === 1 || value === true;
}

function toNullable<T>(value: T | undefined): T | null {
  return value === undefined ? null : value;
}

function toJsonNullable(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

function parseJsonNullable<T>(raw: string | null): T | undefined {
  if (raw === null || raw === undefined) {
    return undefined;
  }
  return JSON.parse(raw) as T;
}

export interface SqliteAppSettingsRow {
  id: string;
  schema_version: number;
  default_checkin_radius_meters: number;
  default_accuracy_meters: number;
  ui_locale: string;
  last_backup_at: string | null;
  created_at: string;
  updated_at: string;
}

export function toSqliteAppSettings(entity: AppSettings): SqliteAppSettingsRow {
  const valid = parseAppSettings(entity);
  return {
    id: valid.id,
    schema_version: valid.schemaVersion,
    default_checkin_radius_meters: valid.defaultCheckinRadiusMeters,
    default_accuracy_meters: valid.defaultAccuracyMeters,
    ui_locale: valid.uiLocale,
    last_backup_at: toNullable(valid.lastBackupAt),
    created_at: valid.createdAt,
    updated_at: valid.updatedAt
  };
}

export function fromSqliteAppSettings(row: SqliteAppSettingsRow): AppSettings {
  return {
    id: row.id as AppSettings["id"],
    schemaVersion: row.schema_version,
    defaultCheckinRadiusMeters: row.default_checkin_radius_meters,
    defaultAccuracyMeters: row.default_accuracy_meters,
    uiLocale: row.ui_locale as AppSettings["uiLocale"],
    ...(row.last_backup_at !== null ? { lastBackupAt: row.last_backup_at } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export interface SqliteCollectionRow {
  id: string;
  name: string;
  description: string | null;
  collection_type: string;
  category_id: string | null;
  template_id: string | null;
  template_version: string | null;
  completion_statuses: string;
  visibility: string;
  cover_media_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteCollection(entity: Collection): SqliteCollectionRow {
  const valid = parseCollection(entity);
  return {
    id: valid.id,
    name: valid.name,
    description: toNullable(valid.description),
    collection_type: valid.collectionType,
    category_id: toNullable(valid.categoryId),
    template_id: toNullable(valid.templateId),
    template_version: toNullable(valid.templateVersion),
    completion_statuses: JSON.stringify(valid.completionStatuses),
    visibility: valid.visibility,
    cover_media_id: toNullable(valid.coverMediaId),
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteCollection(row: SqliteCollectionRow): Collection {
  return {
    id: row.id,
    name: row.name,
    ...(row.description !== null ? { description: row.description } : {}),
    collectionType: row.collection_type as Collection["collectionType"],
    ...(row.category_id !== null ? { categoryId: row.category_id } : {}),
    ...(row.template_id !== null ? { templateId: row.template_id } : {}),
    ...(row.template_version !== null
      ? { templateVersion: row.template_version }
      : {}),
    completionStatuses: JSON.parse(
      row.completion_statuses
    ) as Collection["completionStatuses"],
    visibility: row.visibility as Collection["visibility"],
    ...(row.cover_media_id !== null ? { coverMediaId: row.cover_media_id } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqlitePlaceRow {
  id: string;
  name: string;
  country_code: string | null;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  timezone: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqlitePlace(entity: Place): SqlitePlaceRow {
  const valid = parsePlace(entity);
  return {
    id: valid.id,
    name: valid.name,
    country_code: toNullable(valid.countryCode),
    latitude: toNullable(valid.latitude),
    longitude: toNullable(valid.longitude),
    address: toNullable(valid.address),
    timezone: toNullable(valid.timezone),
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqlitePlace(row: SqlitePlaceRow): Place {
  return {
    id: row.id,
    name: row.name,
    ...(row.country_code !== null ? { countryCode: row.country_code } : {}),
    ...(row.latitude !== null ? { latitude: row.latitude } : {}),
    ...(row.longitude !== null ? { longitude: row.longitude } : {}),
    ...(row.address !== null ? { address: row.address } : {}),
    ...(row.timezone !== null ? { timezone: row.timezone } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteCollectionEntryRow {
  id: string;
  collection_id: string;
  place_id: string | null;
  title: string;
  description: string | null;
  status: string;
  attributes: string | null;
  sort_order: number;
  checkin_radius_meters: number | null;
  template_id: string | null;
  template_entry_id: string | null;
  template_version: string | null;
  is_user_modified: SqliteBool;
  user_modified_fields: string | null;
  user_modified_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteCollectionEntry(
  entity: CollectionEntry
): SqliteCollectionEntryRow {
  const valid = collectionEntrySchema.parse(entity);
  return {
    id: valid.id,
    collection_id: valid.collectionId,
    place_id: toNullable(valid.placeId),
    title: valid.title,
    description: toNullable(valid.description),
    status: valid.status,
    attributes: toJsonNullable(valid.attributes),
    sort_order: valid.sortOrder,
    checkin_radius_meters: toNullable(valid.checkinRadiusMeters),
    template_id: toNullable(valid.templateId),
    template_entry_id: toNullable(valid.templateEntryId),
    template_version: toNullable(valid.templateVersion),
    is_user_modified: toSqliteBool(valid.isUserModified),
    user_modified_fields: toJsonNullable(valid.userModifiedFields),
    user_modified_at: toNullable(valid.userModifiedAt),
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteCollectionEntry(
  row: SqliteCollectionEntryRow
): CollectionEntry {
  const attributes = parseJsonNullable<Record<string, unknown>>(row.attributes);
  const userModifiedFields = parseJsonNullable<string[]>(
    row.user_modified_fields
  );
  return {
    id: row.id,
    collectionId: row.collection_id,
    ...(row.place_id !== null ? { placeId: row.place_id } : {}),
    title: row.title,
    ...(row.description !== null ? { description: row.description } : {}),
    status: row.status as CollectionEntry["status"],
    ...(attributes !== undefined ? { attributes } : {}),
    sortOrder: row.sort_order,
    ...(row.checkin_radius_meters !== null
      ? { checkinRadiusMeters: row.checkin_radius_meters }
      : {}),
    ...(row.template_id !== null ? { templateId: row.template_id } : {}),
    ...(row.template_entry_id !== null
      ? { templateEntryId: row.template_entry_id }
      : {}),
    ...(row.template_version !== null
      ? { templateVersion: row.template_version }
      : {}),
    isUserModified: fromSqliteBool(row.is_user_modified),
    ...(userModifiedFields !== undefined ? { userModifiedFields } : {}),
    ...(row.user_modified_at !== null
      ? { userModifiedAt: row.user_modified_at }
      : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteVisitRow {
  id: string;
  entry_id: string;
  visited_at: string;
  timezone: string | null;
  checkin_method: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  distance_to_target: number | null;
  notes: string | null;
  rating: number | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteVisit(entity: Visit): SqliteVisitRow {
  const valid = parseVisit(entity);
  return {
    id: valid.id,
    entry_id: valid.entryId,
    visited_at: valid.visitedAt,
    timezone: toNullable(valid.timezone),
    checkin_method: valid.checkinMethod,
    latitude: toNullable(valid.latitude),
    longitude: toNullable(valid.longitude),
    accuracy: toNullable(valid.accuracy),
    distance_to_target: toNullable(valid.distanceToTarget),
    notes: toNullable(valid.notes),
    rating: toNullable(valid.rating),
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteVisit(row: SqliteVisitRow): Visit {
  return {
    id: row.id,
    entryId: row.entry_id,
    visitedAt: row.visited_at,
    ...(row.timezone !== null ? { timezone: row.timezone } : {}),
    checkinMethod: row.checkin_method as Visit["checkinMethod"],
    ...(row.latitude !== null ? { latitude: row.latitude } : {}),
    ...(row.longitude !== null ? { longitude: row.longitude } : {}),
    ...(row.accuracy !== null ? { accuracy: row.accuracy } : {}),
    ...(row.distance_to_target !== null
      ? { distanceToTarget: row.distance_to_target }
      : {}),
    ...(row.notes !== null ? { notes: row.notes } : {}),
    ...(row.rating !== null ? { rating: row.rating } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteMediaRow {
  id: string;
  kind: string;
  mime_type: string;
  storage_key: string;
  size_bytes: number;
  sha256: string;
  width: number | null;
  height: number | null;
  taken_at: string | null;
  exif_stripped: SqliteBool;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteMedia(entity: Media): SqliteMediaRow {
  const valid = mediaSchema.parse(entity);
  return {
    id: valid.id,
    kind: valid.kind,
    mime_type: valid.mimeType,
    storage_key: valid.storageKey,
    size_bytes: valid.sizeBytes,
    sha256: valid.sha256,
    width: toNullable(valid.width),
    height: toNullable(valid.height),
    taken_at: toNullable(valid.takenAt),
    exif_stripped: toSqliteBool(valid.exifStripped),
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteMedia(row: SqliteMediaRow): Media {
  return {
    id: row.id,
    kind: row.kind as Media["kind"],
    mimeType: row.mime_type,
    storageKey: row.storage_key,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    ...(row.width !== null ? { width: row.width } : {}),
    ...(row.height !== null ? { height: row.height } : {}),
    ...(row.taken_at !== null ? { takenAt: row.taken_at } : {}),
    exifStripped: fromSqliteBool(row.exif_stripped),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteEntryMediaRow {
  id: string;
  entry_id: string;
  media_id: string;
  sort_order: number;
  is_cover: SqliteBool;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteEntryMedia(entity: EntryMedia): SqliteEntryMediaRow {
  const valid = entryMediaSchema.parse(entity);
  return {
    id: valid.id,
    entry_id: valid.entryId,
    media_id: valid.mediaId,
    sort_order: valid.sortOrder,
    is_cover: toSqliteBool(valid.isCover),
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteEntryMedia(row: SqliteEntryMediaRow): EntryMedia {
  return {
    id: row.id,
    entryId: row.entry_id,
    mediaId: row.media_id,
    sortOrder: row.sort_order,
    isCover: fromSqliteBool(row.is_cover),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteVisitMediaRow {
  id: string;
  visit_id: string;
  media_id: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteVisitMedia(entity: VisitMedia): SqliteVisitMediaRow {
  const valid = parseVisitMedia(entity);
  return {
    id: valid.id,
    visit_id: valid.visitId,
    media_id: valid.mediaId,
    sort_order: valid.sortOrder,
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteVisitMedia(row: SqliteVisitMediaRow): VisitMedia {
  return {
    id: row.id,
    visitId: row.visit_id,
    mediaId: row.media_id,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteCategoryRow {
  id: string;
  name: string;
  parent_id: string | null;
  icon: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteCategory(entity: Category): SqliteCategoryRow {
  const valid = parseCategory(entity);
  return {
    id: valid.id,
    name: valid.name,
    parent_id: toNullable(valid.parentId),
    icon: toNullable(valid.icon),
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteCategory(row: SqliteCategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    ...(row.parent_id !== null ? { parentId: row.parent_id } : {}),
    ...(row.icon !== null ? { icon: row.icon } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteTagRow {
  id: string;
  name: string;
  color: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteTag(entity: Tag): SqliteTagRow {
  const valid = parseTag(entity);
  return {
    id: valid.id,
    name: valid.name,
    color: toNullable(valid.color),
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteTag(row: SqliteTagRow): Tag {
  return {
    id: row.id,
    name: row.name,
    ...(row.color !== null ? { color: row.color } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteEntryTagRow {
  id: string;
  entry_id: string;
  tag_id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteEntryTag(entity: EntryTag): SqliteEntryTagRow {
  const valid = parseEntryTag(entity);
  return {
    id: valid.id,
    entry_id: valid.entryId,
    tag_id: valid.tagId,
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteEntryTag(row: SqliteEntryTagRow): EntryTag {
  return {
    id: row.id,
    entryId: row.entry_id,
    tagId: row.tag_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteCustomFieldRow {
  id: string;
  collection_id: string;
  key: string;
  label: string;
  field_type: string;
  config: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteCustomField(entity: CustomField): SqliteCustomFieldRow {
  const valid = parseCustomField(entity);
  return {
    id: valid.id,
    collection_id: valid.collectionId,
    key: valid.key,
    label: valid.label,
    field_type: valid.fieldType,
    config: toJsonNullable(valid.config),
    sort_order: valid.sortOrder,
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteCustomField(row: SqliteCustomFieldRow): CustomField {
  const config = parseJsonNullable<Record<string, unknown>>(row.config);
  return {
    id: row.id,
    collectionId: row.collection_id,
    key: row.key,
    label: row.label,
    fieldType: row.field_type as CustomField["fieldType"],
    ...(config !== undefined ? { config } : {}),
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteFieldValueRow {
  id: string;
  entry_id: string;
  field_id: string;
  value_json: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteFieldValue(entity: FieldValue): SqliteFieldValueRow {
  const valid = parseFieldValue(entity);
  return {
    id: valid.id,
    entry_id: valid.entryId,
    field_id: valid.fieldId,
    value_json: toJsonNullable(valid.value),
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteFieldValue(row: SqliteFieldValueRow): FieldValue {
  const value = parseJsonNullable<unknown>(row.value_json);
  return {
    id: row.id,
    entryId: row.entry_id,
    fieldId: row.field_id,
    ...(value !== undefined ? { value } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteTranslationRow {
  id: string;
  owner_type: string;
  owner_id: string;
  field: string;
  locale: string;
  text: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteTranslation(entity: Translation): SqliteTranslationRow {
  const valid = parseTranslation(entity);
  return {
    id: valid.id,
    owner_type: valid.ownerType,
    owner_id: valid.ownerId,
    field: valid.field,
    locale: valid.locale,
    text: valid.text,
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteTranslation(row: SqliteTranslationRow): Translation {
  return {
    id: row.id,
    ownerType: row.owner_type as Translation["ownerType"],
    ownerId: row.owner_id,
    field: row.field as Translation["field"],
    locale: row.locale as Translation["locale"],
    text: row.text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteCatalogTemplateRow {
  id: string;
  template_id: string;
  template_version: string;
  title: string;
  source_name: string;
  source_url: string | null;
  license: string;
  attribution: string;
  retrieved_at: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteCatalogTemplate(
  entity: CatalogTemplate
): SqliteCatalogTemplateRow {
  const valid = parseCatalogTemplate(entity);
  return {
    id: valid.id,
    template_id: valid.templateId,
    template_version: valid.templateVersion,
    title: valid.title,
    source_name: valid.sourceName,
    source_url: toNullable(valid.sourceUrl),
    license: valid.license,
    attribution: valid.attribution,
    retrieved_at: valid.retrievedAt,
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteCatalogTemplate(
  row: SqliteCatalogTemplateRow
): CatalogTemplate {
  return {
    id: row.id,
    templateId: row.template_id,
    templateVersion: row.template_version,
    title: row.title,
    sourceName: row.source_name,
    ...(row.source_url !== null ? { sourceUrl: row.source_url } : {}),
    license: row.license,
    attribution: row.attribution,
    retrievedAt: row.retrieved_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteCatalogTemplateEntryRow {
  id: string;
  template_id: string;
  template_version: string;
  template_entry_id: string;
  title: string;
  description: string | null;
  country_code: string | null;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  suggested_checkin_radius_meters: number | null;
  official_url: string | null;
  source_name: string | null;
  source_url: string | null;
  license: string | null;
  attribution: string | null;
  retrieved_at: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteCatalogTemplateEntry(
  entity: CatalogTemplateEntry
): SqliteCatalogTemplateEntryRow {
  const valid = parseCatalogTemplateEntry(entity);
  return {
    id: valid.id,
    template_id: valid.templateId,
    template_version: valid.templateVersion,
    template_entry_id: valid.templateEntryId,
    title: valid.title,
    description: toNullable(valid.description),
    country_code: toNullable(valid.countryCode),
    latitude: toNullable(valid.latitude),
    longitude: toNullable(valid.longitude),
    address: toNullable(valid.address),
    suggested_checkin_radius_meters: toNullable(
      valid.suggestedCheckinRadiusMeters
    ),
    official_url: toNullable(valid.officialUrl),
    source_name: toNullable(valid.sourceName),
    source_url: toNullable(valid.sourceUrl),
    license: toNullable(valid.license),
    attribution: toNullable(valid.attribution),
    retrieved_at: toNullable(valid.retrievedAt),
    sort_order: valid.sortOrder,
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteCatalogTemplateEntry(
  row: SqliteCatalogTemplateEntryRow
): CatalogTemplateEntry {
  return {
    id: row.id,
    templateId: row.template_id,
    templateVersion: row.template_version,
    templateEntryId: row.template_entry_id,
    title: row.title,
    ...(row.description !== null ? { description: row.description } : {}),
    ...(row.country_code !== null ? { countryCode: row.country_code } : {}),
    ...(row.latitude !== null ? { latitude: row.latitude } : {}),
    ...(row.longitude !== null ? { longitude: row.longitude } : {}),
    ...(row.address !== null ? { address: row.address } : {}),
    ...(row.suggested_checkin_radius_meters !== null
      ? { suggestedCheckinRadiusMeters: row.suggested_checkin_radius_meters }
      : {}),
    ...(row.official_url !== null ? { officialUrl: row.official_url } : {}),
    ...(row.source_name !== null ? { sourceName: row.source_name } : {}),
    ...(row.source_url !== null ? { sourceUrl: row.source_url } : {}),
    ...(row.license !== null ? { license: row.license } : {}),
    ...(row.attribution !== null ? { attribution: row.attribution } : {}),
    ...(row.retrieved_at !== null ? { retrievedAt: row.retrieved_at } : {}),
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}

export interface SqliteBackupHistoryRow {
  id: string;
  kind: string;
  format_version: number;
  schema_version: number;
  file_name: string | null;
  item_counts: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toSqliteBackupHistory(
  entity: BackupHistory
): SqliteBackupHistoryRow {
  const valid = parseBackupHistory(entity);
  return {
    id: valid.id,
    kind: valid.kind,
    format_version: valid.formatVersion,
    schema_version: valid.schemaVersion,
    file_name: toNullable(valid.fileName),
    item_counts: toJsonNullable(valid.itemCounts),
    created_at: valid.createdAt,
    updated_at: valid.updatedAt,
    deleted_at: toNullable(valid.deletedAt)
  };
}

export function fromSqliteBackupHistory(
  row: SqliteBackupHistoryRow
): BackupHistory {
  const itemCounts = parseJsonNullable<BackupHistory["itemCounts"]>(
    row.item_counts
  );
  return {
    id: row.id,
    kind: row.kind as BackupHistory["kind"],
    formatVersion: row.format_version,
    schemaVersion: row.schema_version,
    ...(row.file_name !== null ? { fileName: row.file_name } : {}),
    ...(itemCounts !== undefined ? { itemCounts } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {})
  };
}
