import type { z } from "zod";
import type {
  appSettingsSchema,
  backupHistorySchema,
  backupManifestCountsSchema,
  backupManifestSchema,
  baseEntitySchema,
  catalogTemplateEntrySchema,
  catalogTemplateSchema,
  categorySchema,
  checkinMethodSchema,
  collectionEntrySchema,
  collectionSchema,
  collectionTypeSchema,
  completionKeySchema,
  customFieldSchema,
  customFieldTypeSchema,
  entryMediaSchema,
  entryStatusSchema,
  entryTagSchema,
  fieldValueSchema,
  gpsVisitInputSchema,
  isoDateTimeSchema,
  localeSchema,
  manualVisitInputSchema,
  mediaKindSchema,
  mediaSchema,
  placeSchema,
  tagSchema,
  translationFieldSchema,
  translationOwnerTypeSchema,
  translationSchema,
  visibilitySchema,
  visitMediaSchema,
  visitSchema
} from "./schemas.js";

export type { UUID } from "./id.js";

export type ISODateTime = z.infer<typeof isoDateTimeSchema>;
export type Locale = z.infer<typeof localeSchema>;
export type CollectionType = z.infer<typeof collectionTypeSchema>;
export type Visibility = z.infer<typeof visibilitySchema>;
export type EntryStatus = z.infer<typeof entryStatusSchema>;
export type CompletionKey = z.infer<typeof completionKeySchema>;
export type CheckinMethod = z.infer<typeof checkinMethodSchema>;
export type MediaKind = z.infer<typeof mediaKindSchema>;
export type CustomFieldType = z.infer<typeof customFieldTypeSchema>;
export type TranslationOwnerType = z.infer<typeof translationOwnerTypeSchema>;
export type TranslationField = z.infer<typeof translationFieldSchema>;

export type BaseEntity = z.infer<typeof baseEntitySchema>;
export type Collection = z.infer<typeof collectionSchema>;
export type Place = z.infer<typeof placeSchema>;
export type CollectionEntry = z.infer<typeof collectionEntrySchema>;
export type Visit = z.infer<typeof visitSchema>;
export type Media = z.infer<typeof mediaSchema>;
export type EntryMedia = z.infer<typeof entryMediaSchema>;
export type VisitMedia = z.infer<typeof visitMediaSchema>;
export type Category = z.infer<typeof categorySchema>;
export type Tag = z.infer<typeof tagSchema>;
export type EntryTag = z.infer<typeof entryTagSchema>;
export type CustomField = z.infer<typeof customFieldSchema>;
export type FieldValue = z.infer<typeof fieldValueSchema>;
export type Translation = z.infer<typeof translationSchema>;
export type CatalogTemplate = z.infer<typeof catalogTemplateSchema>;
export type CatalogTemplateEntry = z.infer<typeof catalogTemplateEntrySchema>;
export type BackupHistory = z.infer<typeof backupHistorySchema>;
export type BackupManifestCounts = z.infer<typeof backupManifestCountsSchema>;
export type BackupManifest = z.infer<typeof backupManifestSchema>;
export type AppSettings = z.infer<typeof appSettingsSchema>;
export type ManualVisitInput = z.infer<typeof manualVisitInputSchema>;
export type GpsVisitInput = z.infer<typeof gpsVisitInputSchema>;

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export type EntryDisplayBadge = EntryStatus | "visited";

export interface EntryDisplayProjection {
  entryId: string;
  /** Persisted status on CollectionEntry; never "visited". */
  status: EntryStatus;
  /** Derived from active (non-deleted) Visit records for this entry. */
  isVisited: boolean;
  /** Count of active (non-deleted) Visit records for this entry. */
  visitCount: number;
  isCollected: boolean;
  isPlanned: boolean;
  isExcluded: boolean;
  /**
   * Display badges per Spec v1.2 §4.2 table.
   * For collected + active Visit, includes BOTH "collected" and "visited".
   */
  badges: EntryDisplayBadge[];
}

export interface ManualVisitResult {
  /** Unmodified CollectionEntry; status is NEVER changed by creating a Visit. */
  entry: CollectionEntry;
  visit: Visit;
}

export interface AfterVisitDeletedResult {
  /** Unmodified CollectionEntry; status remains its persisted value. */
  entry: CollectionEntry;
  display: EntryDisplayProjection;
}

export interface CompletionStats {
  /** Total non-deleted entries in the collection (including excluded). */
  totalActive: number;
  /** Non-deleted entries with status === "excluded". */
  excludedCount: number;
  /** Denominator: totalActive - excludedCount. */
  eligibleCount: number;
  /** Numerator: eligible entries matching completionStatuses (counted at most once each). */
  completedCount: number;
  /** completedCount / eligibleCount, or null when eligibleCount === 0. */
  rate: number | null;
  /** Percentage 0–100 (rounded to 2 decimal places), or null when eligibleCount === 0. */
  percentage: number | null;
}

export interface CheckinEligibilityInput {
  distanceMeters: number;
  accuracyMeters: number;
  entry: Pick<CollectionEntry, "checkinRadiusMeters">;
  settings?: Partial<
    Pick<AppSettings, "defaultCheckinRadiusMeters" | "defaultAccuracyMeters">
  >;
}

export interface CheckinEligibilityResult {
  eligible: boolean;
  withinRadius: boolean;
  withinAccuracy: boolean;
  radiusMeters: number;
  maxAccuracyMeters: number;
  distanceMeters: number;
  accuracyMeters: number;
}

export type GpsCheckinErrorCode =
  | "ENTRY_DELETED"
  | "PLACE_MISSING_COORDINATES"
  | "ACCURACY_TOO_LOW"
  | "OUT_OF_RADIUS"
  | "ACCURACY_AND_RADIUS_FAILED";

export interface GpsVisitResult {
  /** Unmodified CollectionEntry; status is NEVER changed by creating a GPS Visit. */
  entry: CollectionEntry;
  visit: Visit;
  eligibility: CheckinEligibilityResult;
}
