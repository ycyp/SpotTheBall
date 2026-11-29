/**
 * Native SQLite DDL v1 aligned 1-to-1 with `docs/DATABASE_SCHEMA.md §3`.
 *
 * - `schemaVersion` remains 1.
 * - Includes Phase 4/5 empty tables (`achievements`, `collection_shares`, `app_devices`,
 *   `sync_operations`) to avoid future structural migrations; no Phase 4/5 flows write to them.
 * - Enforces `PRAGMA foreign_keys = ON`, `CHECK (id = 'singleton')`, and
 *   `CHECK (status IN ('not_visited','planned','collected','excluded'))` (never `'visited'`).
 */
export const SQLITE_TABLE_NAMES = [
  "schema_migrations",
  "app_settings",
  "collections",
  "places",
  "collection_entries",
  "visits",
  "media",
  "entry_media",
  "visit_media",
  "categories",
  "tags",
  "entry_tags",
  "custom_fields",
  "field_values",
  "translations",
  "catalog_templates",
  "catalog_template_entries",
  "backup_history",
  // Phase 4 / 5 placeholder tables (empty in Phase 1-3)
  "achievements",
  "collection_shares",
  "app_devices",
  "sync_operations"
] as const;

export const SQLITE_DDL_V1 = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  id TEXT PRIMARY KEY CHECK (id = 'singleton'),
  schema_version INTEGER NOT NULL,
  default_checkin_radius_meters INTEGER NOT NULL DEFAULT 200,
  default_accuracy_meters INTEGER NOT NULL DEFAULT 50,
  ui_locale TEXT NOT NULL DEFAULT 'zh-Hant',
  last_backup_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  collection_type TEXT NOT NULL,
  category_id TEXT,
  template_id TEXT,
  template_version TEXT,
  completion_statuses TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private',
  cover_media_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS places (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  country_code TEXT,
  latitude REAL,
  longitude REAL,
  address TEXT,
  timezone TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS collection_entries (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  place_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL CHECK (status IN ('not_visited','planned','collected','excluded')),
  attributes TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  checkin_radius_meters INTEGER,
  template_id TEXT,
  template_entry_id TEXT,
  template_version TEXT,
  is_user_modified INTEGER NOT NULL DEFAULT 0,
  user_modified_fields TEXT,
  user_modified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (collection_id) REFERENCES collections(id),
  FOREIGN KEY (place_id) REFERENCES places(id)
);

CREATE TABLE IF NOT EXISTS visits (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL,
  visited_at TEXT NOT NULL,
  timezone TEXT,
  checkin_method TEXT NOT NULL CHECK (checkin_method IN ('gps','manual')),
  latitude REAL,
  longitude REAL,
  accuracy REAL,
  distance_to_target REAL,
  notes TEXT,
  rating INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (entry_id) REFERENCES collection_entries(id)
);

CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('photo','video','other')),
  mime_type TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  taken_at TEXT,
  exif_stripped INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS entry_media (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL,
  media_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_cover INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (entry_id) REFERENCES collection_entries(id),
  FOREIGN KEY (media_id) REFERENCES media(id)
);

CREATE TABLE IF NOT EXISTS visit_media (
  id TEXT PRIMARY KEY,
  visit_id TEXT NOT NULL,
  media_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (visit_id) REFERENCES visits(id),
  FOREIGN KEY (media_id) REFERENCES media(id)
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT,
  icon TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (parent_id) REFERENCES categories(id)
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS entry_tags (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE (entry_id, tag_id),
  FOREIGN KEY (entry_id) REFERENCES collection_entries(id),
  FOREIGN KEY (tag_id) REFERENCES tags(id)
);

CREATE TABLE IF NOT EXISTS custom_fields (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  field_type TEXT NOT NULL,
  config TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (collection_id) REFERENCES collections(id)
);

CREATE TABLE IF NOT EXISTS field_values (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL,
  field_id TEXT NOT NULL,
  value_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE (entry_id, field_id),
  FOREIGN KEY (entry_id) REFERENCES collection_entries(id),
  FOREIGN KEY (field_id) REFERENCES custom_fields(id)
);

CREATE TABLE IF NOT EXISTS translations (
  id TEXT PRIMARY KEY,
  owner_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  field TEXT NOT NULL,
  locale TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE (owner_type, owner_id, field, locale)
);

CREATE TABLE IF NOT EXISTS catalog_templates (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL,
  template_version TEXT NOT NULL,
  title TEXT NOT NULL,
  source_name TEXT NOT NULL,
  source_url TEXT,
  license TEXT NOT NULL,
  attribution TEXT NOT NULL,
  retrieved_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE (template_id, template_version)
);

CREATE TABLE IF NOT EXISTS catalog_template_entries (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL,
  template_version TEXT NOT NULL,
  template_entry_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  country_code TEXT,
  latitude REAL,
  longitude REAL,
  address TEXT,
  suggested_checkin_radius_meters INTEGER,
  official_url TEXT,
  source_name TEXT,
  source_url TEXT,
  license TEXT,
  attribution TEXT,
  retrieved_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE (template_id, template_version, template_entry_id)
);

CREATE TABLE IF NOT EXISTS backup_history (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  format_version INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  file_name TEXT,
  item_counts TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS achievements (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  unlocked_at TEXT,
  payload TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS collection_shares (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  visibility TEXT NOT NULL,
  snapshot_json TEXT,
  remote_id TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS app_devices (
  id TEXT PRIMARY KEY,
  name TEXT,
  platform TEXT,
  last_seen_at TEXT,
  sync_cursor TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS sync_operations (
  id TEXT PRIMARY KEY,
  device_id TEXT,
  op_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_entries_collection ON collection_entries(collection_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_entries_place ON collection_entries(place_id);
CREATE INDEX IF NOT EXISTS idx_entries_status ON collection_entries(status, deleted_at);
CREATE INDEX IF NOT EXISTS idx_visits_entry ON visits(entry_id, deleted_at, visited_at);
CREATE INDEX IF NOT EXISTS idx_entry_media_entry ON entry_media(entry_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_entry_media_media ON entry_media(media_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_visit_media_visit ON visit_media(visit_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_visit_media_media ON visit_media(media_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_media_storage_key ON media(storage_key);
CREATE INDEX IF NOT EXISTS idx_translations_owner ON translations(owner_type, owner_id, locale);
`;
