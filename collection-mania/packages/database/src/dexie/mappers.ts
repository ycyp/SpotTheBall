import {
  appSettingsSchema,
  backupHistorySchema,
  catalogTemplateEntrySchema,
  catalogTemplateSchema,
  categorySchema,
  collectionEntrySchema,
  collectionSchema,
  customFieldSchema,
  entryMediaSchema,
  entryTagSchema,
  fieldValueSchema,
  mediaSchema,
  placeSchema,
  tagSchema,
  translationSchema,
  visitMediaSchema,
  visitSchema,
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
import type {
  DexieBool,
  DexieCollectionEntryRow,
  DexieEntryMediaRow,
  DexieMediaRow
} from "./schema.js";

function toDexieBool(value: boolean | undefined): DexieBool {
  return value ? 1 : 0;
}

function fromDexieBool(value: DexieBool | boolean | undefined): boolean {
  return value === 1 || value === true;
}

export function toDexieCollectionEntry(
  entry: CollectionEntry
): DexieCollectionEntryRow {
  const valid = collectionEntrySchema.parse(entry);
  return {
    ...valid,
    isUserModified: toDexieBool(valid.isUserModified)
  };
}

export function fromDexieCollectionEntry(
  row: DexieCollectionEntryRow
): CollectionEntry {
  return {
    ...row,
    isUserModified: fromDexieBool(row.isUserModified)
  };
}

export function toDexieMedia(media: Media): DexieMediaRow {
  const valid = mediaSchema.parse(media);
  return {
    ...valid,
    exifStripped: toDexieBool(valid.exifStripped)
  };
}

export function fromDexieMedia(row: DexieMediaRow): Media {
  return {
    ...row,
    exifStripped: fromDexieBool(row.exifStripped)
  };
}

export function toDexieEntryMedia(link: EntryMedia): DexieEntryMediaRow {
  const valid = entryMediaSchema.parse(link);
  return {
    ...valid,
    isCover: toDexieBool(valid.isCover)
  };
}

export function fromDexieEntryMedia(row: DexieEntryMediaRow): EntryMedia {
  return {
    ...row,
    isCover: fromDexieBool(row.isCover)
  };
}

export const parseCollection = (value: Collection): Collection =>
  collectionSchema.parse(value);
export const parsePlace = (value: Place): Place => placeSchema.parse(value);
export const parseVisit = (value: Visit): Visit => visitSchema.parse(value);
export const parseVisitMedia = (value: VisitMedia): VisitMedia =>
  visitMediaSchema.parse(value);
export const parseCategory = (value: Category): Category =>
  categorySchema.parse(value);
export const parseTag = (value: Tag): Tag => tagSchema.parse(value);
export const parseEntryTag = (value: EntryTag): EntryTag =>
  entryTagSchema.parse(value);
export const parseCustomField = (value: CustomField): CustomField =>
  customFieldSchema.parse(value);
export const parseFieldValue = (value: FieldValue): FieldValue =>
  fieldValueSchema.parse(value);
export const parseTranslation = (value: Translation): Translation =>
  translationSchema.parse(value);
export const parseCatalogTemplate = (value: CatalogTemplate): CatalogTemplate =>
  catalogTemplateSchema.parse(value);
export const parseCatalogTemplateEntry = (
  value: CatalogTemplateEntry
): CatalogTemplateEntry => catalogTemplateEntrySchema.parse(value);
export const parseBackupHistory = (value: BackupHistory): BackupHistory =>
  backupHistorySchema.parse(value);
export const parseAppSettings = (value: AppSettings): AppSettings =>
  appSettingsSchema.parse(value);
