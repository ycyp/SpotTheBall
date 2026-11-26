export const SCHEMA_VERSION = 1 as const;

export const BACKUP_FORMAT = "collectbox" as const;
export const BACKUP_FORMAT_VERSION = 1 as const;

export const DEFAULT_CHECKIN_RADIUS_METERS = 200;
export const DEFAULT_ACCURACY_METERS = 50;
export const LOCAL_RETENTION_DAYS = 30;

export const APP_SETTINGS_ID = "singleton" as const;

export const SUPPORTED_LOCALES = ["zh-Hant", "ja", "en"] as const;
export const DEFAULT_UI_LOCALE = "zh-Hant" as const;

export const COLLECTION_TYPES = ["curated", "custom", "inventory"] as const;
export const VISIBILITIES = ["private", "unlisted", "public"] as const;

/**
 * Only persisted CollectionEntry.status values.
 * "visited" is NEVER persisted here; it is derived from active Visit records.
 */
export const ENTRY_STATUSES = [
  "not_visited",
  "planned",
  "collected",
  "excluded"
] as const;

/**
 * Allowed keys in Collection.completionStatuses.
 * Includes the derived "visited" key alongside persisted EntryStatus values.
 */
export const COMPLETION_KEYS = [
  "visited",
  "not_visited",
  "planned",
  "collected",
  "excluded"
] as const;

export const DEFAULT_COMPLETION_STATUSES = ["visited", "collected"] as const;

export const CHECKIN_METHODS = ["gps", "manual"] as const;
export const MEDIA_KINDS = ["photo", "video", "other"] as const;
export const CUSTOM_FIELD_TYPES = ["text", "number", "date", "select"] as const;

export const TRANSLATION_OWNER_TYPES = [
  "collection",
  "entry",
  "place",
  "category",
  "tag",
  "template",
  "template_entry"
] as const;

export const TRANSLATION_FIELDS = [
  "name",
  "title",
  "description",
  "address",
  "alias"
] as const;
