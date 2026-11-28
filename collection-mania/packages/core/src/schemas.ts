import { z } from "zod";
import {
  APP_SETTINGS_ID,
  BACKUP_FORMAT,
  CHECKIN_METHODS,
  COLLECTION_TYPES,
  COMPLETION_KEYS,
  CUSTOM_FIELD_TYPES,
  DEFAULT_ACCURACY_METERS,
  DEFAULT_CHECKIN_RADIUS_METERS,
  DEFAULT_COMPLETION_STATUSES,
  DEFAULT_UI_LOCALE,
  ENTRY_STATUSES,
  MEDIA_KINDS,
  SCHEMA_VERSION,
  SUPPORTED_LOCALES,
  TRANSLATION_FIELDS,
  TRANSLATION_OWNER_TYPES,
  VISIBILITIES
} from "./constants.js";
import { isUuidV7 } from "./id.js";

export const uuidSchema = z.string().refine(isUuidV7, {
  message: "Must be a valid UUIDv7"
});

export const isoDateTimeSchema = z.string().datetime({ offset: true });

export const localeSchema = z.enum(SUPPORTED_LOCALES);
export const collectionTypeSchema = z.enum(COLLECTION_TYPES);
export const visibilitySchema = z.enum(VISIBILITIES);

/**
 * Persisted EntryStatus enum. Explicitly excludes "visited".
 */
export const entryStatusSchema = z.enum(ENTRY_STATUSES);

/**
 * Completion key enum. May include derived key "visited".
 */
export const completionKeySchema = z.enum(COMPLETION_KEYS);

export const checkinMethodSchema = z.enum(CHECKIN_METHODS);
export const mediaKindSchema = z.enum(MEDIA_KINDS);
export const phase1MediaKindSchema = z.literal("photo");
export const customFieldTypeSchema = z.enum(CUSTOM_FIELD_TYPES);
export const translationOwnerTypeSchema = z.enum(TRANSLATION_OWNER_TYPES);
export const translationFieldSchema = z.enum(TRANSLATION_FIELDS);

const WINDOWS_DRIVE_PREFIX = /^[a-zA-Z]:/;
const URI_SCHEME_PREFIX = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/**
 * Relative app-internal media storage key (e.g. `${mediaId}.jpg`).
 * Rejects device absolute paths, file:// URIs, backslashes, and path traversal.
 */
export const storageKeySchema = z
  .string()
  .min(1, "storageKey must not be empty")
  .refine((value) => !value.startsWith("/") && !value.startsWith("\\"), {
    message: "storageKey must be a relative key, not an absolute path"
  })
  .refine((value) => !WINDOWS_DRIVE_PREFIX.test(value), {
    message: "storageKey must not contain a Windows drive path"
  })
  .refine((value) => !URI_SCHEME_PREFIX.test(value), {
    message: "storageKey must not be a URI"
  })
  .refine((value) => !value.includes("\\"), {
    message: "storageKey must use forward slashes only"
  })
  .refine(
    (value) => !value.split("/").some((segment) => segment === ".." || segment === ""),
    {
      message: "storageKey must not contain empty or '..' segments"
    }
  );

export const sha256Schema = z
  .string()
  .regex(/^[0-9a-f]{64}$/i, "Must be a valid 64-character SHA-256 hex string");

export const baseEntitySchema = z.object({
  id: uuidSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  deletedAt: isoDateTimeSchema.optional()
});

export const collectionSchema = baseEntitySchema.extend({
  name: z.string().min(1),
  description: z.string().optional(),
  collectionType: collectionTypeSchema,
  categoryId: uuidSchema.optional(),
  templateId: z.string().min(1).optional(),
  templateVersion: z.string().min(1).optional(),
  completionStatuses: z
    .array(completionKeySchema)
    .default([...DEFAULT_COMPLETION_STATUSES]),
  visibility: visibilitySchema.default("private"),
  coverMediaId: uuidSchema.optional()
});

/**
 * Place stores location metadata only.
 * Per spec v1.2 §6.2 & §8.2, checkinRadiusMeters does NOT belong on Place.
 */
export const placeSchema = baseEntitySchema
  .extend({
    name: z.string().min(1),
    countryCode: z.string().min(1).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    address: z.string().optional(),
    timezone: z.string().optional()
  })
  .strict();

export const collectionEntrySchema = baseEntitySchema.extend({
  collectionId: uuidSchema,
  placeId: uuidSchema.optional(),
  title: z.string().min(1),
  description: z.string().optional(),
  status: entryStatusSchema,
  attributes: z.record(z.unknown()).optional(),
  sortOrder: z.number().int().default(0),
  checkinRadiusMeters: z.number().positive().optional(),
  templateId: z.string().min(1).optional(),
  templateEntryId: z.string().min(1).optional(),
  templateVersion: z.string().min(1).optional(),
  isUserModified: z.boolean().optional(),
  userModifiedFields: z.array(z.string()).optional(),
  userModifiedAt: isoDateTimeSchema.optional()
});

export const visitSchema = baseEntitySchema.extend({
  entryId: uuidSchema,
  visitedAt: isoDateTimeSchema,
  timezone: z.string().optional(),
  checkinMethod: checkinMethodSchema,
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracy: z.number().nonnegative().optional(),
  distanceToTarget: z.number().nonnegative().optional(),
  notes: z.string().optional(),
  rating: z.number().int().min(1).max(5).optional()
});

export const mediaSchema = baseEntitySchema.extend({
  kind: mediaKindSchema,
  mimeType: z.string().min(1),
  storageKey: storageKeySchema,
  sizeBytes: z.number().int().nonnegative(),
  sha256: sha256Schema,
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  takenAt: isoDateTimeSchema.optional(),
  exifStripped: z.boolean()
});

export const entryMediaSchema = baseEntitySchema.extend({
  entryId: uuidSchema,
  mediaId: uuidSchema,
  sortOrder: z.number().int().default(0),
  isCover: z.boolean().optional()
});

export const visitMediaSchema = baseEntitySchema.extend({
  visitId: uuidSchema,
  mediaId: uuidSchema,
  sortOrder: z.number().int().default(0)
});

export const categorySchema = baseEntitySchema.extend({
  name: z.string().min(1),
  parentId: uuidSchema.optional(),
  icon: z.string().optional()
});

export const tagSchema = baseEntitySchema.extend({
  name: z.string().min(1),
  color: z.string().optional()
});

export const entryTagSchema = baseEntitySchema.extend({
  entryId: uuidSchema,
  tagId: uuidSchema
});

export const customFieldSchema = baseEntitySchema.extend({
  collectionId: uuidSchema,
  key: z.string().min(1),
  label: z.string().min(1),
  fieldType: customFieldTypeSchema,
  config: z.record(z.unknown()).optional(),
  sortOrder: z.number().int().default(0)
});

export const fieldValueSchema = baseEntitySchema.extend({
  entryId: uuidSchema,
  fieldId: uuidSchema,
  value: z.unknown().optional()
});

export const translationSchema = baseEntitySchema.extend({
  ownerType: translationOwnerTypeSchema,
  ownerId: z.string().min(1),
  field: translationFieldSchema,
  locale: localeSchema,
  text: z.string().min(1)
});

export const catalogTemplateSchema = z.object({
  id: z.string().min(1),
  templateId: z.string().min(1),
  templateVersion: z.string().min(1),
  title: z.string().min(1),
  sourceName: z.string().min(1),
  sourceUrl: z.string().url().optional(),
  license: z.string().min(1),
  attribution: z.string().min(1),
  retrievedAt: isoDateTimeSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  deletedAt: isoDateTimeSchema.optional()
});

export const catalogTemplateEntrySchema = z.object({
  id: z.string().min(1),
  templateId: z.string().min(1),
  templateVersion: z.string().min(1),
  templateEntryId: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  countryCode: z.string().min(1).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  address: z.string().optional(),
  suggestedCheckinRadiusMeters: z.number().positive().optional(),
  officialUrl: z.string().url().optional(),
  sourceName: z.string().min(1).optional(),
  sourceUrl: z.string().url().optional(),
  license: z.string().min(1).optional(),
  attribution: z.string().min(1).optional(),
  retrievedAt: isoDateTimeSchema.optional(),
  sortOrder: z.number().int().default(0),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  deletedAt: isoDateTimeSchema.optional()
});

export const backupHistorySchema = baseEntitySchema.extend({
  kind: z.enum(["export", "import"]),
  formatVersion: z.number().int().positive(),
  schemaVersion: z.number().int().positive(),
  fileName: z.string().optional(),
  itemCounts: z.record(z.number().int().nonnegative()).optional()
});

export const backupManifestCountsSchema = z.object({
  collections: z.number().int().nonnegative(),
  entries: z.number().int().nonnegative(),
  places: z.number().int().nonnegative(),
  visits: z.number().int().nonnegative(),
  media: z.number().int().nonnegative()
});

export const backupManifestSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  formatVersion: z.number().int().positive(),
  schemaVersion: z.number().int().positive(),
  appVersion: z.string().min(1),
  createdAt: isoDateTimeSchema,
  deviceId: z.string().min(1),
  includesOriginals: z.boolean(),
  includesThumbnails: z.boolean(),
  includesDeleted: z.boolean(),
  counts: backupManifestCountsSchema
});

export const appSettingsSchema = z.object({
  id: z.literal(APP_SETTINGS_ID),
  schemaVersion: z.number().int().positive().default(SCHEMA_VERSION),
  defaultCheckinRadiusMeters: z
    .number()
    .positive()
    .default(DEFAULT_CHECKIN_RADIUS_METERS),
  defaultAccuracyMeters: z.number().positive().default(DEFAULT_ACCURACY_METERS),
  uiLocale: localeSchema.default(DEFAULT_UI_LOCALE),
  lastBackupAt: isoDateTimeSchema.optional(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema
});

export const manualVisitInputSchema = z.object({
  id: uuidSchema.optional(),
  visitedAt: isoDateTimeSchema.optional(),
  timezone: z.string().optional(),
  notes: z.string().optional(),
  rating: z.number().int().min(1).max(5).optional(),
  now: isoDateTimeSchema.optional()
});

export const gpsVisitInputSchema = z.object({
  id: uuidSchema.optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().nonnegative(),
  visitedAt: isoDateTimeSchema.optional(),
  timezone: z.string().optional(),
  notes: z.string().optional(),
  rating: z.number().int().min(1).max(5).optional(),
  now: isoDateTimeSchema.optional()
});
