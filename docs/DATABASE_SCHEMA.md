# DATABASE_SCHEMA.md

> 對應產品規格 v1.2  
> schemaVersion：**1**  
> 引擎：Web = IndexedDB（Dexie）；iOS／Android = SQLite  
> Domain 相同，SQL／Dexie 只是 Adapter 細節

時間一律存 UTC ISO 8601 字串。ID 一律 **UUIDv7 字串**，客戶端產生。  
查詢預設排除 `deleted_at IS NOT NULL`；備份與 reconcile 可 `includeDeleted`。

---

## 1. 常數

| 鍵 | 值 |
| --- | --- |
| `schemaVersion` | `1` |
| `defaultCheckinRadiusMeters` | `200` |
| `defaultAccuracyMeters` | `50` |
| `localRetentionDays` | `30`（僅無同步時實體清除） |

`app_settings` 必須有且僅有一列，`id = 'singleton'`（非 UUIDv7 的例外，避免多列設定）。

---

## 2. 列舉

```text
collection_type: curated | custom | inventory
visibility:      private | unlisted | public
entry_status:    not_visited | planned | collected | excluded
                 ※ 沒有 visited
checkin_method:  gps | manual
media_kind:      photo | video | other
locale:          zh-Hant | ja | en
```

`completion_statuses` 存 JSON 陣列，元素為 `visited | not_visited | planned | collected | excluded`。  
其中 `visited` 是完成率用的**衍生鍵**，不是 `entry_status`。

---

## 3. SQLite DDL（schemaVersion 1）

Phase 4／5 的表一併建空表，避免之後大遷移；Application 在對應 Phase 前不得對其寫入業務流程。

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE app_settings (
  id TEXT PRIMARY KEY CHECK (id = 'singleton'),
  schema_version INTEGER NOT NULL,
  default_checkin_radius_meters INTEGER NOT NULL DEFAULT 200,
  default_accuracy_meters INTEGER NOT NULL DEFAULT 50,
  ui_locale TEXT NOT NULL DEFAULT 'zh-Hant',
  last_backup_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  collection_type TEXT NOT NULL,
  category_id TEXT,
  template_id TEXT,
  template_version TEXT,
  completion_statuses TEXT NOT NULL, -- JSON array
  visibility TEXT NOT NULL DEFAULT 'private',
  cover_media_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE places (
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

CREATE TABLE collection_entries (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  place_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL CHECK (status IN ('not_visited','planned','collected','excluded')),
  attributes TEXT, -- JSON object
  sort_order INTEGER NOT NULL DEFAULT 0,
  checkin_radius_meters INTEGER,
  template_id TEXT,
  template_entry_id TEXT,
  template_version TEXT,
  is_user_modified INTEGER NOT NULL DEFAULT 0,
  user_modified_fields TEXT, -- JSON string array
  user_modified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (collection_id) REFERENCES collections(id),
  FOREIGN KEY (place_id) REFERENCES places(id)
);

CREATE TABLE visits (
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

CREATE TABLE media (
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

CREATE TABLE entry_media (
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

CREATE TABLE visit_media (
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

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT,
  icon TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (parent_id) REFERENCES categories(id)
);

CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE entry_tags (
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

CREATE TABLE custom_fields (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  field_type TEXT NOT NULL, -- text | number | date | select
  config TEXT, -- JSON
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (collection_id) REFERENCES collections(id)
);

CREATE TABLE field_values (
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

CREATE TABLE translations (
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

CREATE TABLE catalog_templates (
  id TEXT PRIMARY KEY, -- 可用 templateId 字串或 UUIDv7；對外穩定 ID 另存 template_id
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

CREATE TABLE catalog_template_entries (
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

CREATE TABLE backup_history (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL, -- export | import
  format_version INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  file_name TEXT,
  item_counts TEXT, -- JSON
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

-- Phase 4／5：先建表，不實作流程
CREATE TABLE achievements (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  unlocked_at TEXT,
  payload TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE collection_shares (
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

CREATE TABLE app_devices (
  id TEXT PRIMARY KEY,
  name TEXT,
  platform TEXT,
  last_seen_at TEXT,
  sync_cursor TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE sync_operations (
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

CREATE INDEX idx_entries_collection ON collection_entries(collection_id, deleted_at);
CREATE INDEX idx_entries_place ON collection_entries(place_id);
CREATE INDEX idx_entries_status ON collection_entries(status, deleted_at);
CREATE INDEX idx_visits_entry ON visits(entry_id, deleted_at, visited_at);
CREATE INDEX idx_entry_media_entry ON entry_media(entry_id, deleted_at);
CREATE INDEX idx_entry_media_media ON entry_media(media_id, deleted_at);
CREATE INDEX idx_visit_media_visit ON visit_media(visit_id, deleted_at);
CREATE INDEX idx_visit_media_media ON visit_media(media_id, deleted_at);
CREATE INDEX idx_media_storage_key ON media(storage_key);
CREATE INDEX idx_translations_owner ON translations(owner_type, owner_id, locale);
```

初始化：

```sql
INSERT INTO schema_migrations(version, applied_at) VALUES (1, strftime('%Y-%m-%dT%H:%M:%SZ','now'));

INSERT INTO app_settings (
  id, schema_version, default_checkin_radius_meters, default_accuracy_meters,
  ui_locale, created_at, updated_at
) VALUES (
  'singleton', 1, 200, 50, 'zh-Hant',
  strftime('%Y-%m-%dT%H:%M:%SZ','now'),
  strftime('%Y-%m-%dT%H:%M:%SZ','now')
);
```

---

## 4. Dexie 對照（Web）

資料庫名稱：`collectbox`，`version(1)`。

布林用 `0 | 1`。JSON 欄位在 JS 存陣列／物件，寫入 Adapter 時序列化（Dexie 可直接存物件，SQLite 必須 JSON 字串；**Repository 進出用 Domain 型別**）。

```ts
this.version(1).stores({
  appSettings: 'id',
  collections: 'id, collectionType, deletedAt, updatedAt, templateId',
  places: 'id, countryCode, deletedAt',
  collectionEntries: 'id, collectionId, placeId, status, deletedAt, templateEntryId, [collectionId+deletedAt]',
  visits: 'id, entryId, visitedAt, deletedAt, [entryId+deletedAt]',
  media: 'id, storageKey, sha256, kind, deletedAt',
  entryMedia: 'id, entryId, mediaId, deletedAt, [entryId+mediaId]',
  visitMedia: 'id, visitId, mediaId, deletedAt',
  categories: 'id, parentId, deletedAt',
  tags: 'id, name, deletedAt',
  entryTags: 'id, entryId, tagId, [entryId+tagId]',
  customFields: 'id, collectionId, key, deletedAt',
  fieldValues: 'id, entryId, fieldId, [entryId+fieldId]',
  translations: 'id, [ownerType+ownerId+field+locale], locale',
  catalogTemplates: 'id, [templateId+templateVersion]',
  catalogTemplateEntries: 'id, [templateId+templateVersion+templateEntryId], templateEntryId',
  backupHistory: 'id, kind, createdAt',
  achievements: 'id, code',
  collectionShares: 'id, collectionId',
  appDevices: 'id, platform',
  syncOperations: 'id, entityType, entityId, occurredAt',
  schemaMigrations: 'version'
});
```

Blob 不進 Dexie 表：另用 `BlobStore`（例如 `collectbox-blobs` IndexedDB object store，key = `storageKey`）。

---

## 5. 衍生查詢（不得做成資料欄）

```ts
isVisited(entryId) =
  EXISTS visit WHERE entry_id = entryId AND deleted_at IS NULL

completion(collection):
  eligible = entries in collection
             WHERE deleted_at IS NULL AND status != 'excluded'
  done = eligible WHERE
             ('visited' in completion_statuses AND isVisited(id))
          OR (status in completion_statuses AND status != 'visited')
  rate = done.length / eligible.length   // eligible=0 則顯示 —
```

同一 Entry 命中多個 completion key，分子仍 +1。

---

## 6. 關聯與刪除

| 動作 | 規則 |
| --- | --- |
| 刪 Collection | 詢問是否連帶軟刪 entries／visits；Media 僅在引用數為 0 時軟刪＋可排程清檔 |
| 刪 Entry | 軟刪該 Entry 的 visits、entry_media、entry_tags、field_values；**先數 Media 引用** |
| 刪 Visit | 軟刪該 Visit 與 visit_media；重算畫面 isVisited |
| 刪 Media | 無有效 entry_media、visit_media、collections.cover_media_id 才可軟刪並清 blob |
| 引用計數 | 只算 `deleted_at IS NULL` |

30 天實體清除：僅當 `app_devices` 沒有同步中的裝置。Phase 1 沒有同步，可實作本機垃圾回收，但備份仍應能含軟刪列（manifest `includesDeleted`）。

---

## 7. 遷移

- 單一來源：`schema_migrations.version`
- 匯入 `.collectbox`：`manifest.schemaVersion > app` → **拒絕**
- `manifest.schemaVersion < app`：Phase 1 可拒絕或只支援從 1 還原；完整舊檔升級放 Phase 3
- 禁止手改表結構卻不增加 version

---

## 8. 完整性檢查（匯入／啟動）

1. FK：entry.collection_id、visit.entry_id、place_id、media links
2. `status` 不屬於四值之一 → 失敗
3. 每個 media.storage_key 在備份 originals 中找得到（若 `includesOriginals`）
4. sha256 相符
5. 無「有效 entry_media 指向已刪且無 tombstone 策略的 media」
6. `app_settings` 恰一列

檢查失敗必須讓使用者看到原因，不得靜默少圖。
