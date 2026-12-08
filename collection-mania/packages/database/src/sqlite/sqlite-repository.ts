import {
  APP_SETTINGS_ID,
  SCHEMA_VERSION,
  type AppSettings,
  type FieldValue,
  type ISODateTime,
  type Translation,
  type TranslationOwnerType,
  type UUID
} from "@collection-mania/core";
import { validateDatabaseSnapshot } from "../integrity.js";
import { runSchemaMigrations, type MigrationRunResult } from "../migrate.js";
import { createDefaultAppSettings } from "../migrations.js";
import { sortVisitsByVisitedAtAsc } from "../visit-order.js";
import type {
  AppSettingsRepository,
  BackupHistoryRepository,
  CatalogTemplateRepository,
  CategoryRepository,
  CollectionEntryRepository,
  CollectionRepository,
  CustomFieldRepository,
  DatabaseSnapshot,
  EntryMediaRepository,
  EntryTagRepository,
  FieldValueRepository,
  IntegrityCheckOptions,
  IntegrityReport,
  ListOptions,
  MediaDeleteResult,
  MediaRefCounts,
  MediaRepository,
  PlaceRepository,
  Repositories,
  SchemaMigrationRecord,
  TagRepository,
  TranslationRepository,
  VisitMediaRepository,
  VisitRepository
} from "../repositories.js";
import type { SqliteConnection } from "./connection.js";
import {
  fromSqliteAppSettings,
  fromSqliteBackupHistory,
  fromSqliteCatalogTemplate,
  fromSqliteCatalogTemplateEntry,
  fromSqliteCategory,
  fromSqliteCollection,
  fromSqliteCollectionEntry,
  fromSqliteCustomField,
  fromSqliteEntryMedia,
  fromSqliteEntryTag,
  fromSqliteFieldValue,
  fromSqliteMedia,
  fromSqlitePlace,
  fromSqliteTag,
  fromSqliteTranslation,
  fromSqliteVisit,
  fromSqliteVisitMedia,
  toSqliteAppSettings,
  toSqliteBackupHistory,
  toSqliteCatalogTemplate,
  toSqliteCatalogTemplateEntry,
  toSqliteCategory,
  toSqliteCollection,
  toSqliteCollectionEntry,
  toSqliteCustomField,
  toSqliteEntryMedia,
  toSqliteEntryTag,
  toSqliteFieldValue,
  toSqliteMedia,
  toSqlitePlace,
  toSqliteTag,
  toSqliteTranslation,
  toSqliteVisit,
  toSqliteVisitMedia,
  type SqliteAppSettingsRow,
  type SqliteBackupHistoryRow,
  type SqliteCatalogTemplateEntryRow,
  type SqliteCatalogTemplateRow,
  type SqliteCategoryRow,
  type SqliteCollectionEntryRow,
  type SqliteCollectionRow,
  type SqliteCustomFieldRow,
  type SqliteEntryMediaRow,
  type SqliteEntryTagRow,
  type SqliteFieldValueRow,
  type SqliteMediaRow,
  type SqlitePlaceRow,
  type SqliteTagRow,
  type SqliteTranslationRow,
  type SqliteVisitMediaRow,
  type SqliteVisitRow
} from "./mappers.js";
import { SQLITE_DDL_V1 } from "./schema.js";

export interface SqliteRepositoriesConfig {
  /** Set true if caller already enabled PRAGMA foreign_keys and ran SQLITE_DDL_V1 synchronously. */
  schemaReady?: boolean;
}

function activeClause(options?: ListOptions): string {
  return options?.includeDeleted ? "" : " AND deleted_at IS NULL";
}

function activeWhere(options?: ListOptions): string {
  return options?.includeDeleted ? "" : " WHERE deleted_at IS NULL";
}

function collectionValues(r: SqliteCollectionRow): unknown[] {
  return [
    r.id,
    r.name,
    r.description,
    r.collection_type,
    r.category_id,
    r.template_id,
    r.template_version,
    r.completion_statuses,
    r.visibility,
    r.cover_media_id,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function placeValues(r: SqlitePlaceRow): unknown[] {
  return [
    r.id,
    r.name,
    r.country_code,
    r.latitude,
    r.longitude,
    r.address,
    r.timezone,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function entryValues(r: SqliteCollectionEntryRow): unknown[] {
  return [
    r.id,
    r.collection_id,
    r.place_id,
    r.title,
    r.description,
    r.status,
    r.attributes,
    r.sort_order,
    r.checkin_radius_meters,
    r.template_id,
    r.template_entry_id,
    r.template_version,
    r.is_user_modified,
    r.user_modified_fields,
    r.user_modified_at,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function visitValues(r: SqliteVisitRow): unknown[] {
  return [
    r.id,
    r.entry_id,
    r.visited_at,
    r.timezone,
    r.checkin_method,
    r.latitude,
    r.longitude,
    r.accuracy,
    r.distance_to_target,
    r.notes,
    r.rating,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function mediaValues(r: SqliteMediaRow): unknown[] {
  return [
    r.id,
    r.kind,
    r.mime_type,
    r.storage_key,
    r.size_bytes,
    r.sha256,
    r.width,
    r.height,
    r.taken_at,
    r.exif_stripped,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function entryMediaValues(r: SqliteEntryMediaRow): unknown[] {
  return [
    r.id,
    r.entry_id,
    r.media_id,
    r.sort_order,
    r.is_cover,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function visitMediaValues(r: SqliteVisitMediaRow): unknown[] {
  return [
    r.id,
    r.visit_id,
    r.media_id,
    r.sort_order,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function categoryValues(r: SqliteCategoryRow): unknown[] {
  return [
    r.id,
    r.name,
    r.parent_id,
    r.icon,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function tagValues(r: SqliteTagRow): unknown[] {
  return [r.id, r.name, r.color, r.created_at, r.updated_at, r.deleted_at];
}

function entryTagValues(r: SqliteEntryTagRow): unknown[] {
  return [
    r.id,
    r.entry_id,
    r.tag_id,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function customFieldValues(r: SqliteCustomFieldRow): unknown[] {
  return [
    r.id,
    r.collection_id,
    r.key,
    r.label,
    r.field_type,
    r.config,
    r.sort_order,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function fieldValueValues(r: SqliteFieldValueRow): unknown[] {
  return [
    r.id,
    r.entry_id,
    r.field_id,
    r.value_json,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function translationValues(r: SqliteTranslationRow): unknown[] {
  return [
    r.id,
    r.owner_type,
    r.owner_id,
    r.field,
    r.locale,
    r.text,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function catalogTemplateValues(r: SqliteCatalogTemplateRow): unknown[] {
  return [
    r.id,
    r.template_id,
    r.template_version,
    r.title,
    r.source_name,
    r.source_url,
    r.license,
    r.attribution,
    r.retrieved_at,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function catalogTemplateEntryValues(
  r: SqliteCatalogTemplateEntryRow
): unknown[] {
  return [
    r.id,
    r.template_id,
    r.template_version,
    r.template_entry_id,
    r.title,
    r.description,
    r.country_code,
    r.latitude,
    r.longitude,
    r.address,
    r.suggested_checkin_radius_meters,
    r.official_url,
    r.source_name,
    r.source_url,
    r.license,
    r.attribution,
    r.retrieved_at,
    r.sort_order,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function backupHistoryValues(r: SqliteBackupHistoryRow): unknown[] {
  return [
    r.id,
    r.kind,
    r.format_version,
    r.schema_version,
    r.file_name,
    r.item_counts,
    r.created_at,
    r.updated_at,
    r.deleted_at
  ];
}

function appSettingsValues(r: SqliteAppSettingsRow): unknown[] {
  return [
    r.id,
    r.schema_version,
    r.default_checkin_radius_meters,
    r.default_accuracy_meters,
    r.ui_locale,
    r.last_backup_at,
    r.created_at,
    r.updated_at
  ];
}

/**
 * Driver-agnostic SQLite Repository Adapter implementing `Repositories`.
 *
 * Depends strictly on `SqliteConnection` — contains ZERO imports of `better-sqlite3`,
 * `@capacitor-community/sqlite`, or `sql.js`.
 */
export class SqliteRepositories implements Repositories {
  readonly connection: SqliteConnection;
  private schemaReady: boolean;
  private txDepth = 0;

  readonly collections: CollectionRepository;
  readonly entries: CollectionEntryRepository;
  readonly places: PlaceRepository;
  readonly visits: VisitRepository;
  readonly media: MediaRepository;
  readonly entryMedia: EntryMediaRepository;
  readonly visitMedia: VisitMediaRepository;
  readonly categories: CategoryRepository;
  readonly tags: TagRepository;
  readonly entryTags: EntryTagRepository;
  readonly customFields: CustomFieldRepository;
  readonly fieldValues: FieldValueRepository;
  readonly translations: TranslationRepository;
  readonly catalogTemplates: CatalogTemplateRepository;
  readonly backupHistory: BackupHistoryRepository;
  readonly settings: AppSettingsRepository;

  constructor(
    connection: SqliteConnection,
    config: SqliteRepositoriesConfig = {}
  ) {
    this.connection = connection;
    this.schemaReady = config.schemaReady ?? false;

    const countMediaRefsInternal = async (
      mediaId: UUID
    ): Promise<MediaRefCounts> => {
      await this.ensureSchema();
      const entryMediaRow = await this.connection
        .prepare(
          "SELECT COUNT(*) AS cnt FROM entry_media WHERE media_id = ? AND deleted_at IS NULL"
        )
        .get<{ cnt: number }>([mediaId]);
      const visitMediaRow = await this.connection
        .prepare(
          "SELECT COUNT(*) AS cnt FROM visit_media WHERE media_id = ? AND deleted_at IS NULL"
        )
        .get<{ cnt: number }>([mediaId]);
      const coversRow = await this.connection
        .prepare(
          "SELECT COUNT(*) AS cnt FROM collections WHERE cover_media_id = ? AND deleted_at IS NULL"
        )
        .get<{ cnt: number }>([mediaId]);

      const entryMedia = entryMediaRow?.cnt ?? 0;
      const visitMedia = visitMediaRow?.cnt ?? 0;
      const collectionCovers = coversRow?.cnt ?? 0;

      return {
        total: entryMedia + visitMedia + collectionCovers,
        entryMedia,
        visitMedia,
        collectionCovers
      };
    };

    this.collections = {
      getById: async (id, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(
            `SELECT * FROM collections WHERE id = ?${activeClause(options)}`
          )
          .get<SqliteCollectionRow>([id]);
        return row ? fromSqliteCollection(row) : undefined;
      },
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM collections${activeWhere(options)}`)
          .all<SqliteCollectionRow>();
        return rows.map(fromSqliteCollection);
      },
      listByTemplateId: async (templateId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM collections WHERE template_id = ?${activeClause(options)}`
          )
          .all<SqliteCollectionRow>([templateId]);
        return rows.map(fromSqliteCollection);
      },
      create: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteCollection(entity);
        await this.connection
          .prepare(`
            INSERT INTO collections (
              id, name, description, collection_type, category_id,
              template_id, template_version, completion_statuses, visibility,
              cover_media_id, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(collectionValues(row));
        return fromSqliteCollection(row);
      },
      update: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteCollection(entity);
        const info = await this.connection
          .prepare(`
            UPDATE collections SET
              name = ?, description = ?, collection_type = ?,
              category_id = ?, template_id = ?, template_version = ?,
              completion_statuses = ?, visibility = ?,
              cover_media_id = ?, created_at = ?,
              updated_at = ?, deleted_at = ?
            WHERE id = ?
          `)
          .run([
            row.name,
            row.description,
            row.collection_type,
            row.category_id,
            row.template_id,
            row.template_version,
            row.completion_statuses,
            row.visibility,
            row.cover_media_id,
            row.created_at,
            row.updated_at,
            row.deleted_at,
            row.id
          ]);
        if (info.changes === 0) {
          throw new Error(`Collection not found: ${row.id}`);
        }
        return fromSqliteCollection(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE collections SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      }
    };

    this.places = {
      getById: async (id, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(`SELECT * FROM places WHERE id = ?${activeClause(options)}`)
          .get<SqlitePlaceRow>([id]);
        return row ? fromSqlitePlace(row) : undefined;
      },
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM places${activeWhere(options)}`)
          .all<SqlitePlaceRow>();
        return rows.map(fromSqlitePlace);
      },
      listByCountry: async (countryCode, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM places WHERE country_code = ?${activeClause(options)}`
          )
          .all<SqlitePlaceRow>([countryCode]);
        return rows.map(fromSqlitePlace);
      },
      create: async (entity) => {
        await this.ensureSchema();
        const row = toSqlitePlace(entity);
        await this.connection
          .prepare(`
            INSERT INTO places (
              id, name, country_code, latitude, longitude, address, timezone,
              created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(placeValues(row));
        return fromSqlitePlace(row);
      },
      update: async (entity) => {
        await this.ensureSchema();
        const row = toSqlitePlace(entity);
        const info = await this.connection
          .prepare(`
            UPDATE places SET
              name = ?, country_code = ?, latitude = ?,
              longitude = ?, address = ?, timezone = ?,
              created_at = ?, updated_at = ?, deleted_at = ?
            WHERE id = ?
          `)
          .run([
            row.name,
            row.country_code,
            row.latitude,
            row.longitude,
            row.address,
            row.timezone,
            row.created_at,
            row.updated_at,
            row.deleted_at,
            row.id
          ]);
        if (info.changes === 0) {
          throw new Error(`Place not found: ${row.id}`);
        }
        return fromSqlitePlace(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE places SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      }
    };

    this.entries = {
      getById: async (id, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(
            `SELECT * FROM collection_entries WHERE id = ?${activeClause(options)}`
          )
          .get<SqliteCollectionEntryRow>([id]);
        return row ? fromSqliteCollectionEntry(row) : undefined;
      },
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM collection_entries${activeWhere(options)}`)
          .all<SqliteCollectionEntryRow>();
        return rows.map(fromSqliteCollectionEntry);
      },
      listByCollection: async (collectionId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM collection_entries WHERE collection_id = ?${activeClause(options)} ORDER BY sort_order ASC`
          )
          .all<SqliteCollectionEntryRow>([collectionId]);
        return rows.map(fromSqliteCollectionEntry);
      },
      listByPlace: async (placeId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM collection_entries WHERE place_id = ?${activeClause(options)}`
          )
          .all<SqliteCollectionEntryRow>([placeId]);
        return rows.map(fromSqliteCollectionEntry);
      },
      listByTemplateEntryId: async (templateEntryId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM collection_entries WHERE template_entry_id = ?${activeClause(options)}`
          )
          .all<SqliteCollectionEntryRow>([templateEntryId]);
        return rows.map(fromSqliteCollectionEntry);
      },
      create: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteCollectionEntry(entity);
        await this.connection
          .prepare(`
            INSERT INTO collection_entries (
              id, collection_id, place_id, title, description, status, attributes,
              sort_order, checkin_radius_meters, template_id, template_entry_id,
              template_version, is_user_modified, user_modified_fields, user_modified_at,
              created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(entryValues(row));
        return fromSqliteCollectionEntry(row);
      },
      update: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteCollectionEntry(entity);
        const info = await this.connection
          .prepare(`
            UPDATE collection_entries SET
              collection_id = ?, place_id = ?, title = ?,
              description = ?, status = ?, attributes = ?,
              sort_order = ?, checkin_radius_meters = ?,
              template_id = ?, template_entry_id = ?,
              template_version = ?, is_user_modified = ?,
              user_modified_fields = ?, user_modified_at = ?,
              created_at = ?, updated_at = ?, deleted_at = ?
            WHERE id = ?
          `)
          .run([
            row.collection_id,
            row.place_id,
            row.title,
            row.description,
            row.status,
            row.attributes,
            row.sort_order,
            row.checkin_radius_meters,
            row.template_id,
            row.template_entry_id,
            row.template_version,
            row.is_user_modified,
            row.user_modified_fields,
            row.user_modified_at,
            row.created_at,
            row.updated_at,
            row.deleted_at,
            row.id
          ]);
        if (info.changes === 0) {
          throw new Error(`CollectionEntry not found: ${row.id}`);
        }
        return fromSqliteCollectionEntry(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE collection_entries SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      }
    };

    this.visits = {
      getById: async (id, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(`SELECT * FROM visits WHERE id = ?${activeClause(options)}`)
          .get<SqliteVisitRow>([id]);
        return row ? fromSqliteVisit(row) : undefined;
      },
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM visits${activeWhere(options)}`)
          .all<SqliteVisitRow>();
        return rows.map(fromSqliteVisit);
      },
      listByEntry: async (entryId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM visits WHERE entry_id = ?${activeClause(options)} ORDER BY visited_at ASC`
          )
          .all<SqliteVisitRow>([entryId]);
        return sortVisitsByVisitedAtAsc(rows.map(fromSqliteVisit));
      },
      listActiveByEntry: async (entryId) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            "SELECT * FROM visits WHERE entry_id = ? AND deleted_at IS NULL ORDER BY visited_at ASC"
          )
          .all<SqliteVisitRow>([entryId]);
        return sortVisitsByVisitedAtAsc(rows.map(fromSqliteVisit));
      },
      isEntryVisited: async (entryId) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(
            "SELECT 1 AS hit FROM visits WHERE entry_id = ? AND deleted_at IS NULL LIMIT 1"
          )
          .get<{ hit: number }>([entryId]);
        return Boolean(row);
      },
      create: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteVisit(entity);
        await this.connection
          .prepare(`
            INSERT INTO visits (
              id, entry_id, visited_at, timezone, checkin_method,
              latitude, longitude, accuracy, distance_to_target, notes, rating,
              created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(visitValues(row));
        return fromSqliteVisit(row);
      },
      update: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteVisit(entity);
        const info = await this.connection
          .prepare(`
            UPDATE visits SET
              entry_id = ?, visited_at = ?, timezone = ?,
              checkin_method = ?, latitude = ?, longitude = ?,
              accuracy = ?, distance_to_target = ?,
              notes = ?, rating = ?, created_at = ?,
              updated_at = ?, deleted_at = ?
            WHERE id = ?
          `)
          .run([
            row.entry_id,
            row.visited_at,
            row.timezone,
            row.checkin_method,
            row.latitude,
            row.longitude,
            row.accuracy,
            row.distance_to_target,
            row.notes,
            row.rating,
            row.created_at,
            row.updated_at,
            row.deleted_at,
            row.id
          ]);
        if (info.changes === 0) {
          throw new Error(`Visit not found: ${row.id}`);
        }
        return fromSqliteVisit(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE visits SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      }
    };

    this.media = {
      getById: async (id, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(`SELECT * FROM media WHERE id = ?${activeClause(options)}`)
          .get<SqliteMediaRow>([id]);
        return row ? fromSqliteMedia(row) : undefined;
      },
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM media${activeWhere(options)}`)
          .all<SqliteMediaRow>();
        return rows.map(fromSqliteMedia);
      },
      getByStorageKey: async (storageKey, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(
            `SELECT * FROM media WHERE storage_key = ?${activeClause(options)}`
          )
          .get<SqliteMediaRow>([storageKey]);
        return row ? fromSqliteMedia(row) : undefined;
      },
      listBySha256: async (sha256, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM media WHERE sha256 = ?${activeClause(options)}`
          )
          .all<SqliteMediaRow>([sha256]);
        return rows.map(fromSqliteMedia);
      },
      create: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteMedia(entity);
        await this.connection
          .prepare(`
            INSERT INTO media (
              id, kind, mime_type, storage_key, size_bytes, sha256,
              width, height, taken_at, exif_stripped, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(mediaValues(row));
        return fromSqliteMedia(row);
      },
      update: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteMedia(entity);
        const info = await this.connection
          .prepare(`
            UPDATE media SET
              kind = ?, mime_type = ?, storage_key = ?,
              size_bytes = ?, sha256 = ?, width = ?, height = ?,
              taken_at = ?, exif_stripped = ?,
              created_at = ?, updated_at = ?, deleted_at = ?
            WHERE id = ?
          `)
          .run([
            row.kind,
            row.mime_type,
            row.storage_key,
            row.size_bytes,
            row.sha256,
            row.width,
            row.height,
            row.taken_at,
            row.exif_stripped,
            row.created_at,
            row.updated_at,
            row.deleted_at,
            row.id
          ]);
        if (info.changes === 0) {
          throw new Error(`Media not found: ${row.id}`);
        }
        return fromSqliteMedia(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE media SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      },
      countActiveRefs: countMediaRefsInternal,
      softDeleteIfUnreferenced: async (
        mediaId,
        deletedAt = new Date().toISOString()
      ): Promise<MediaDeleteResult> => {
        return this.runTransaction(async () => {
          const refs = await countMediaRefsInternal(mediaId);
          if (refs.total > 0) {
            return { deleted: false, remainingRefs: refs.total };
          }
          const deleted = await this.media.softDelete(mediaId, deletedAt);
          return { deleted, remainingRefs: 0 };
        });
      }
    };

    this.entryMedia = {
      getById: async (id, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(
            `SELECT * FROM entry_media WHERE id = ?${activeClause(options)}`
          )
          .get<SqliteEntryMediaRow>([id]);
        return row ? fromSqliteEntryMedia(row) : undefined;
      },
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM entry_media${activeWhere(options)}`)
          .all<SqliteEntryMediaRow>();
        return rows.map(fromSqliteEntryMedia);
      },
      listByEntry: async (entryId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM entry_media WHERE entry_id = ?${activeClause(options)} ORDER BY sort_order ASC`
          )
          .all<SqliteEntryMediaRow>([entryId]);
        return rows.map(fromSqliteEntryMedia);
      },
      listByMedia: async (mediaId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM entry_media WHERE media_id = ?${activeClause(options)}`
          )
          .all<SqliteEntryMediaRow>([mediaId]);
        return rows.map(fromSqliteEntryMedia);
      },
      link: async (entryMedia) => {
        await this.ensureSchema();
        const row = toSqliteEntryMedia(entryMedia);
        const mediaRow = await this.connection
          .prepare("SELECT deleted_at FROM media WHERE id = ?")
          .get<{ deleted_at: string | null }>([row.media_id]);
        if (!mediaRow) {
          throw new Error(
            `Foreign key violation: media not found (${row.media_id})`
          );
        }
        if (row.deleted_at === null && mediaRow.deleted_at !== null) {
          throw new Error(
            `Cannot link active entryMedia to soft-deleted media (${row.media_id})`
          );
        }
        await this.connection
          .prepare(`
            INSERT INTO entry_media (
              id, entry_id, media_id, sort_order, is_cover, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(entryMediaValues(row));
        return fromSqliteEntryMedia(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE entry_media SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      },
      softDeleteByEntry: async (
        entryId,
        deletedAt = new Date().toISOString()
      ) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE entry_media SET deleted_at = ?, updated_at = ? WHERE entry_id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, entryId]);
        return info.changes;
      },
      countRefs: async (mediaId) => (await countMediaRefsInternal(mediaId)).total
    };

    this.visitMedia = {
      getById: async (id, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(
            `SELECT * FROM visit_media WHERE id = ?${activeClause(options)}`
          )
          .get<SqliteVisitMediaRow>([id]);
        return row ? fromSqliteVisitMedia(row) : undefined;
      },
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM visit_media${activeWhere(options)}`)
          .all<SqliteVisitMediaRow>();
        return rows.map(fromSqliteVisitMedia);
      },
      listByVisit: async (visitId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM visit_media WHERE visit_id = ?${activeClause(options)} ORDER BY sort_order ASC`
          )
          .all<SqliteVisitMediaRow>([visitId]);
        return rows.map(fromSqliteVisitMedia);
      },
      listByMedia: async (mediaId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM visit_media WHERE media_id = ?${activeClause(options)}`
          )
          .all<SqliteVisitMediaRow>([mediaId]);
        return rows.map(fromSqliteVisitMedia);
      },
      link: async (visitMedia) => {
        await this.ensureSchema();
        const row = toSqliteVisitMedia(visitMedia);
        const mediaRow = await this.connection
          .prepare("SELECT deleted_at FROM media WHERE id = ?")
          .get<{ deleted_at: string | null }>([row.media_id]);
        if (!mediaRow) {
          throw new Error(
            `Foreign key violation: media not found (${row.media_id})`
          );
        }
        if (row.deleted_at === null && mediaRow.deleted_at !== null) {
          throw new Error(
            `Cannot link active visitMedia to soft-deleted media (${row.media_id})`
          );
        }
        await this.connection
          .prepare(`
            INSERT INTO visit_media (
              id, visit_id, media_id, sort_order, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run(visitMediaValues(row));
        return fromSqliteVisitMedia(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE visit_media SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      },
      softDeleteByVisit: async (
        visitId,
        deletedAt = new Date().toISOString()
      ) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE visit_media SET deleted_at = ?, updated_at = ? WHERE visit_id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, visitId]);
        return info.changes;
      }
    };

    this.categories = {
      getById: async (id, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(
            `SELECT * FROM categories WHERE id = ?${activeClause(options)}`
          )
          .get<SqliteCategoryRow>([id]);
        return row ? fromSqliteCategory(row) : undefined;
      },
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM categories${activeWhere(options)}`)
          .all<SqliteCategoryRow>();
        return rows.map(fromSqliteCategory);
      },
      create: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteCategory(entity);
        await this.connection
          .prepare(`
            INSERT INTO categories (id, name, parent_id, icon, created_at, updated_at, deleted_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run(categoryValues(row));
        return fromSqliteCategory(row);
      },
      update: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteCategory(entity);
        const info = await this.connection
          .prepare(`
            UPDATE categories SET
              name = ?, parent_id = ?, icon = ?,
              created_at = ?, updated_at = ?, deleted_at = ?
            WHERE id = ?
          `)
          .run([
            row.name,
            row.parent_id,
            row.icon,
            row.created_at,
            row.updated_at,
            row.deleted_at,
            row.id
          ]);
        if (info.changes === 0) {
          throw new Error(`Category not found: ${row.id}`);
        }
        return fromSqliteCategory(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE categories SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      }
    };

    this.tags = {
      getById: async (id, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(`SELECT * FROM tags WHERE id = ?${activeClause(options)}`)
          .get<SqliteTagRow>([id]);
        return row ? fromSqliteTag(row) : undefined;
      },
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM tags${activeWhere(options)}`)
          .all<SqliteTagRow>();
        return rows.map(fromSqliteTag);
      },
      create: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteTag(entity);
        await this.connection
          .prepare(`
            INSERT INTO tags (id, name, color, created_at, updated_at, deleted_at)
            VALUES (?, ?, ?, ?, ?, ?)
          `)
          .run(tagValues(row));
        return fromSqliteTag(row);
      },
      update: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteTag(entity);
        const info = await this.connection
          .prepare(`
            UPDATE tags SET
              name = ?, color = ?, created_at = ?,
              updated_at = ?, deleted_at = ?
            WHERE id = ?
          `)
          .run([
            row.name,
            row.color,
            row.created_at,
            row.updated_at,
            row.deleted_at,
            row.id
          ]);
        if (info.changes === 0) {
          throw new Error(`Tag not found: ${row.id}`);
        }
        return fromSqliteTag(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE tags SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      }
    };

    this.entryTags = {
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM entry_tags${activeWhere(options)}`)
          .all<SqliteEntryTagRow>();
        return rows.map(fromSqliteEntryTag);
      },
      listByEntry: async (entryId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM entry_tags WHERE entry_id = ?${activeClause(options)}`
          )
          .all<SqliteEntryTagRow>([entryId]);
        return rows.map(fromSqliteEntryTag);
      },
      link: async (entryTag) => {
        await this.ensureSchema();
        const row = toSqliteEntryTag(entryTag);
        const existing = await this.connection
          .prepare(
            "SELECT * FROM entry_tags WHERE entry_id = ? AND tag_id = ?"
          )
          .get<SqliteEntryTagRow>([row.entry_id, row.tag_id]);
        if (existing && existing.deleted_at === null && existing.id !== row.id) {
          throw new Error(
            `Unique constraint violation: entry ${row.entry_id} already linked to tag ${row.tag_id}`
          );
        }
        if (existing && existing.deleted_at !== null && existing.id !== row.id) {
          await this.connection
            .prepare("DELETE FROM entry_tags WHERE id = ?")
            .run([existing.id]);
        }
        await this.connection
          .prepare(`
            INSERT INTO entry_tags (id, entry_id, tag_id, created_at, updated_at, deleted_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              entry_id = excluded.entry_id, tag_id = excluded.tag_id,
              created_at = excluded.created_at, updated_at = excluded.updated_at,
              deleted_at = excluded.deleted_at
          `)
          .run(entryTagValues(row));
        return fromSqliteEntryTag(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE entry_tags SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      },
      softDeleteByEntry: async (
        entryId,
        deletedAt = new Date().toISOString()
      ) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE entry_tags SET deleted_at = ?, updated_at = ? WHERE entry_id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, entryId]);
        return info.changes;
      }
    };

    this.customFields = {
      getById: async (id, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(
            `SELECT * FROM custom_fields WHERE id = ?${activeClause(options)}`
          )
          .get<SqliteCustomFieldRow>([id]);
        return row ? fromSqliteCustomField(row) : undefined;
      },
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM custom_fields${activeWhere(options)}`)
          .all<SqliteCustomFieldRow>();
        return rows.map(fromSqliteCustomField);
      },
      listByCollection: async (collectionId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM custom_fields WHERE collection_id = ?${activeClause(options)} ORDER BY sort_order ASC`
          )
          .all<SqliteCustomFieldRow>([collectionId]);
        return rows.map(fromSqliteCustomField);
      },
      create: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteCustomField(entity);
        await this.connection
          .prepare(`
            INSERT INTO custom_fields (
              id, collection_id, key, label, field_type, config, sort_order,
              created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(customFieldValues(row));
        return fromSqliteCustomField(row);
      },
      update: async (entity) => {
        await this.ensureSchema();
        const row = toSqliteCustomField(entity);
        const info = await this.connection
          .prepare(`
            UPDATE custom_fields SET
              collection_id = ?, key = ?, label = ?,
              field_type = ?, config = ?, sort_order = ?,
              created_at = ?, updated_at = ?, deleted_at = ?
            WHERE id = ?
          `)
          .run([
            row.collection_id,
            row.key,
            row.label,
            row.field_type,
            row.config,
            row.sort_order,
            row.created_at,
            row.updated_at,
            row.deleted_at,
            row.id
          ]);
        if (info.changes === 0) {
          throw new Error(`CustomField not found: ${row.id}`);
        }
        return fromSqliteCustomField(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE custom_fields SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      }
    };

    const upsertFieldValueSql = `
      INSERT INTO field_values (
        id, entry_id, field_id, value_json, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        entry_id = excluded.entry_id, field_id = excluded.field_id,
        value_json = excluded.value_json, created_at = excluded.created_at,
        updated_at = excluded.updated_at, deleted_at = excluded.deleted_at
    `;

    this.fieldValues = {
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM field_values${activeWhere(options)}`)
          .all<SqliteFieldValueRow>();
        return rows.map(fromSqliteFieldValue);
      },
      listByEntry: async (entryId, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM field_values WHERE entry_id = ?${activeClause(options)}`
          )
          .all<SqliteFieldValueRow>([entryId]);
        return rows.map(fromSqliteFieldValue);
      },
      upsert: async (fieldValue) => {
        await this.ensureSchema();
        const parsedRow = toSqliteFieldValue(fieldValue);
        const existing = await this.connection
          .prepare(
            "SELECT * FROM field_values WHERE entry_id = ? AND field_id = ?"
          )
          .get<SqliteFieldValueRow>([parsedRow.entry_id, parsedRow.field_id]);
        if (existing && existing.id !== parsedRow.id) {
          const merged: FieldValue = {
            ...fromSqliteFieldValue(parsedRow),
            id: existing.id,
            createdAt: existing.created_at
          };
          const mergedRow = toSqliteFieldValue(merged);
          await this.connection
            .prepare(upsertFieldValueSql)
            .run(fieldValueValues(mergedRow));
          return fromSqliteFieldValue(mergedRow);
        }
        await this.connection
          .prepare(upsertFieldValueSql)
          .run(fieldValueValues(parsedRow));
        return fromSqliteFieldValue(parsedRow);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE field_values SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      },
      softDeleteByEntry: async (
        entryId,
        deletedAt = new Date().toISOString()
      ) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE field_values SET deleted_at = ?, updated_at = ? WHERE entry_id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, entryId]);
        return info.changes;
      }
    };

    const upsertTranslationSql = `
      INSERT INTO translations (
        id, owner_type, owner_id, field, locale, text, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        owner_type = excluded.owner_type, owner_id = excluded.owner_id,
        field = excluded.field, locale = excluded.locale, text = excluded.text,
        created_at = excluded.created_at, updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
    `;

    this.translations = {
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM translations${activeWhere(options)}`)
          .all<SqliteTranslationRow>();
        return rows.map(fromSqliteTranslation);
      },
      listByOwner: async (
        ownerType: TranslationOwnerType,
        ownerId: string,
        options?: ListOptions
      ) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM translations WHERE owner_type = ? AND owner_id = ?${activeClause(options)}`
          )
          .all<SqliteTranslationRow>([ownerType, ownerId]);
        return rows.map(fromSqliteTranslation);
      },
      upsert: async (translation) => {
        await this.ensureSchema();
        const parsedRow = toSqliteTranslation(translation);
        const existing = await this.connection
          .prepare(
            "SELECT * FROM translations WHERE owner_type = ? AND owner_id = ? AND field = ? AND locale = ?"
          )
          .get<SqliteTranslationRow>([
            parsedRow.owner_type,
            parsedRow.owner_id,
            parsedRow.field,
            parsedRow.locale
          ]);
        if (existing && existing.id !== parsedRow.id) {
          const merged: Translation = {
            ...fromSqliteTranslation(parsedRow),
            id: existing.id,
            createdAt: existing.created_at
          };
          const mergedRow = toSqliteTranslation(merged);
          await this.connection
            .prepare(upsertTranslationSql)
            .run(translationValues(mergedRow));
          return fromSqliteTranslation(mergedRow);
        }
        await this.connection
          .prepare(upsertTranslationSql)
          .run(translationValues(parsedRow));
        return fromSqliteTranslation(parsedRow);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        await this.ensureSchema();
        const info = await this.connection
          .prepare(
            "UPDATE translations SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run([deletedAt, deletedAt, id]);
        return info.changes > 0;
      }
    };

    const upsertTemplateSql = `
      INSERT INTO catalog_templates (
        id, template_id, template_version, title, source_name, source_url,
        license, attribution, retrieved_at, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        template_id = excluded.template_id, template_version = excluded.template_version,
        title = excluded.title, source_name = excluded.source_name, source_url = excluded.source_url,
        license = excluded.license, attribution = excluded.attribution,
        retrieved_at = excluded.retrieved_at, created_at = excluded.created_at,
        updated_at = excluded.updated_at, deleted_at = excluded.deleted_at
    `;
    const upsertTemplateEntrySql = `
      INSERT INTO catalog_template_entries (
        id, template_id, template_version, template_entry_id, title, description,
        country_code, latitude, longitude, address, suggested_checkin_radius_meters,
        official_url, source_name, source_url, license, attribution, retrieved_at,
        sort_order, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        template_id = excluded.template_id, template_version = excluded.template_version,
        template_entry_id = excluded.template_entry_id, title = excluded.title,
        description = excluded.description, country_code = excluded.country_code,
        latitude = excluded.latitude, longitude = excluded.longitude, address = excluded.address,
        suggested_checkin_radius_meters = excluded.suggested_checkin_radius_meters,
        official_url = excluded.official_url, source_name = excluded.source_name,
        source_url = excluded.source_url, license = excluded.license,
        attribution = excluded.attribution, retrieved_at = excluded.retrieved_at,
        sort_order = excluded.sort_order, created_at = excluded.created_at,
        updated_at = excluded.updated_at, deleted_at = excluded.deleted_at
    `;

    this.catalogTemplates = {
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(`SELECT * FROM catalog_templates${activeWhere(options)}`)
          .all<SqliteCatalogTemplateRow>();
        return rows.map(fromSqliteCatalogTemplate);
      },
      getByTemplateVersion: async (templateId, templateVersion, options) => {
        await this.ensureSchema();
        const row = await this.connection
          .prepare(
            `SELECT * FROM catalog_templates WHERE template_id = ? AND template_version = ?${activeClause(options)}`
          )
          .get<SqliteCatalogTemplateRow>([templateId, templateVersion]);
        return row ? fromSqliteCatalogTemplate(row) : undefined;
      },
      upsert: async (template) => {
        await this.ensureSchema();
        const row = toSqliteCatalogTemplate(template);
        const existing = await this.connection
          .prepare(
            "SELECT id FROM catalog_templates WHERE template_id = ? AND template_version = ?"
          )
          .get<{ id: string }>([row.template_id, row.template_version]);
        if (existing && existing.id !== row.id) {
          await this.connection
            .prepare("DELETE FROM catalog_templates WHERE id = ?")
            .run([existing.id]);
        }
        await this.connection
          .prepare(upsertTemplateSql)
          .run(catalogTemplateValues(row));
        return fromSqliteCatalogTemplate(row);
      },
      listEntries: async (templateId, templateVersion, options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM catalog_template_entries WHERE template_id = ? AND template_version = ?${activeClause(options)} ORDER BY sort_order ASC`
          )
          .all<SqliteCatalogTemplateEntryRow>([templateId, templateVersion]);
        return rows.map(fromSqliteCatalogTemplateEntry);
      },
      upsertEntries: async (entries) => {
        await this.ensureSchema();
        const rows = entries.map(toSqliteCatalogTemplateEntry);
        await this.runTransaction(async () => {
          for (const row of rows) {
            const existing = await this.connection
              .prepare(
                "SELECT id FROM catalog_template_entries WHERE template_id = ? AND template_version = ? AND template_entry_id = ?"
              )
              .get<{ id: string }>([
                row.template_id,
                row.template_version,
                row.template_entry_id
              ]);
            if (existing && existing.id !== row.id) {
              await this.connection
                .prepare("DELETE FROM catalog_template_entries WHERE id = ?")
                .run([existing.id]);
            }
            await this.connection
              .prepare(upsertTemplateEntrySql)
              .run(catalogTemplateEntryValues(row));
          }
        });
      }
    };

    this.backupHistory = {
      list: async (options) => {
        await this.ensureSchema();
        const rows = await this.connection
          .prepare(
            `SELECT * FROM backup_history${activeWhere(options)} ORDER BY created_at DESC`
          )
          .all<SqliteBackupHistoryRow>();
        return rows.map(fromSqliteBackupHistory);
      },
      create: async (record) => {
        await this.ensureSchema();
        const row = toSqliteBackupHistory(record);
        await this.connection
          .prepare(`
            INSERT INTO backup_history (
              id, kind, format_version, schema_version, file_name, item_counts,
              created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(backupHistoryValues(row));
        return fromSqliteBackupHistory(row);
      }
    };

    const upsertAppSettingsSql = `
      INSERT INTO app_settings (
        id, schema_version, default_checkin_radius_meters, default_accuracy_meters,
        ui_locale, last_backup_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        schema_version = excluded.schema_version,
        default_checkin_radius_meters = excluded.default_checkin_radius_meters,
        default_accuracy_meters = excluded.default_accuracy_meters,
        ui_locale = excluded.ui_locale,
        last_backup_at = excluded.last_backup_at,
        created_at = excluded.created_at,
        updated_at = excluded.updated_at
    `;

    this.settings = {
      get: async () => {
        await this.ensureSchema();
        const existing = await this.connection
          .prepare("SELECT * FROM app_settings WHERE id = ?")
          .get<SqliteAppSettingsRow>([APP_SETTINGS_ID]);
        if (existing) {
          return fromSqliteAppSettings(existing);
        }
        await this.initialize();
        const initialized = await this.connection
          .prepare("SELECT * FROM app_settings WHERE id = ?")
          .get<SqliteAppSettingsRow>([APP_SETTINGS_ID]);
        if (!initialized) {
          throw new Error("Failed to initialize singleton appSettings");
        }
        return fromSqliteAppSettings(initialized);
      },
      update: async (patch, updatedAt = new Date().toISOString()) => {
        const current = await this.settings.get();
        const nextRow = toSqliteAppSettings({
          ...current,
          ...patch,
          id: APP_SETTINGS_ID,
          createdAt: current.createdAt,
          updatedAt
        } as AppSettings);
        await this.connection
          .prepare(upsertAppSettingsSql)
          .run(appSettingsValues(nextRow));
        return fromSqliteAppSettings(nextRow);
      }
    };
  }

  private async ensureSchema(): Promise<void> {
    if (this.schemaReady) {
      return;
    }
    if (typeof this.connection.open === "function") {
      await this.connection.open();
    }
    await this.connection.pragma("foreign_keys = ON");
    await this.connection.exec(SQLITE_DDL_V1);
    this.schemaReady = true;
  }

  private async listAppliedMigrations(): Promise<SchemaMigrationRecord[]> {
    await this.ensureSchema();
    const rows = await this.connection
      .prepare(
        "SELECT version, applied_at FROM schema_migrations ORDER BY version ASC"
      )
      .all<{ version: number; applied_at: string }>();
    return rows.map((r) => ({ version: r.version, appliedAt: r.applied_at }));
  }

  async runMigrations(
    now: ISODateTime = new Date().toISOString()
  ): Promise<MigrationRunResult> {
    await this.ensureSchema();
    return this.runTransaction(async () =>
      runSchemaMigrations(
        {
          listAppliedMigrations: () => this.listAppliedMigrations(),
          recordMigration: async (record) => {
            await this.connection
              .prepare(
                "INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)"
              )
              .run([record.version, record.appliedAt]);
          }
        },
        { now }
      )
    );
  }

  async initialize(): Promise<void> {
    await this.ensureSchema();
    const now = new Date().toISOString();
    await this.runTransaction(async () => {
      await runSchemaMigrations(
        {
          listAppliedMigrations: () => this.listAppliedMigrations(),
          recordMigration: async (record) => {
            await this.connection
              .prepare(
                "INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)"
              )
              .run([record.version, record.appliedAt]);
          }
        },
        { now }
      );

      const existing = await this.connection
        .prepare("SELECT id FROM app_settings WHERE id = ?")
        .get<{ id: string }>([APP_SETTINGS_ID]);
      if (!existing) {
        const row = toSqliteAppSettings(createDefaultAppSettings(now));
        await this.connection
          .prepare(`
            INSERT INTO app_settings (
              id, schema_version, default_checkin_radius_meters, default_accuracy_meters,
              ui_locale, last_backup_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(appSettingsValues(row));
      }
    });
  }

  async getSchemaVersion(): Promise<number> {
    const migrations = await this.listAppliedMigrations();
    if (migrations.length === 0) {
      await this.initialize();
      return SCHEMA_VERSION;
    }
    return migrations.reduce(
      (max, item) => (item.version > max ? item.version : max),
      0
    );
  }

  async runTransaction<T>(fn: () => Promise<T>): Promise<T> {
    await this.ensureSchema();
    const isOuter = this.txDepth === 0;
    const savepointName = `sp_${this.txDepth}`;
    this.txDepth += 1;

    if (isOuter) {
      await this.connection.beginTransaction();
    } else {
      await this.connection.savepoint(savepointName);
    }

    try {
      const result = await fn();
      if (isOuter) {
        await this.connection.commitTransaction();
      } else {
        await this.connection.releaseSavepoint(savepointName);
      }
      return result;
    } catch (error) {
      if (isOuter) {
        await this.connection.rollbackTransaction();
      } else {
        await this.connection.rollbackToSavepoint(savepointName);
        await this.connection.releaseSavepoint(savepointName);
      }
      throw error;
    } finally {
      this.txDepth -= 1;
    }
  }

  async exportSnapshot(options: ListOptions = {}): Promise<DatabaseSnapshot> {
    await this.initialize();
    const appSettingsRows = await this.connection
      .prepare("SELECT * FROM app_settings")
      .all<SqliteAppSettingsRow>();
    const catalogTemplateEntryRows = await this.connection
      .prepare(`SELECT * FROM catalog_template_entries${activeWhere(options)}`)
      .all<SqliteCatalogTemplateEntryRow>();

    const [
      collections,
      places,
      collectionEntries,
      visits,
      media,
      entryMedia,
      visitMedia,
      categories,
      tags,
      entryTags,
      customFields,
      fieldValues,
      translations,
      catalogTemplates,
      backupHistory
    ] = await Promise.all([
      this.collections.list(options),
      this.places.list(options),
      this.entries.list(options),
      this.visits.list(options),
      this.media.list(options),
      this.entryMedia.list(options),
      this.visitMedia.list(options),
      this.categories.list(options),
      this.tags.list(options),
      this.entryTags.list(options),
      this.customFields.list(options),
      this.fieldValues.list(options),
      this.translations.list(options),
      this.catalogTemplates.list(options),
      this.backupHistory.list(options)
    ]);

    return {
      appSettings: appSettingsRows.map(fromSqliteAppSettings),
      collections,
      places,
      collectionEntries,
      visits,
      media,
      entryMedia,
      visitMedia,
      categories,
      tags,
      entryTags,
      customFields,
      fieldValues,
      translations,
      catalogTemplates,
      catalogTemplateEntries: catalogTemplateEntryRows.map(
        fromSqliteCatalogTemplateEntry
      ),
      backupHistory
    };
  }

  async replaceAllData(snapshot: DatabaseSnapshot): Promise<void> {
    await this.ensureSchema();
    const report = validateDatabaseSnapshot(snapshot);
    if (!report.ok) {
      const details = report.issues.map((i) => i.message).join("; ");
      throw new Error(`Snapshot integrity check failed: ${details}`);
    }

    const parsedSettings = snapshot.appSettings.map(toSqliteAppSettings);
    const parsedCollections = snapshot.collections.map(toSqliteCollection);
    const parsedPlaces = snapshot.places.map(toSqlitePlace);
    const parsedEntries = snapshot.collectionEntries.map(
      toSqliteCollectionEntry
    );
    const parsedVisits = snapshot.visits.map(toSqliteVisit);
    const parsedMedia = snapshot.media.map(toSqliteMedia);
    const parsedEntryMedia = snapshot.entryMedia.map(toSqliteEntryMedia);
    const parsedVisitMedia = snapshot.visitMedia.map(toSqliteVisitMedia);
    const parsedCategories = snapshot.categories.map(toSqliteCategory);
    const parsedTags = snapshot.tags.map(toSqliteTag);
    const parsedEntryTags = snapshot.entryTags.map(toSqliteEntryTag);
    const parsedCustomFields = snapshot.customFields.map(toSqliteCustomField);
    const parsedFieldValues = snapshot.fieldValues.map(toSqliteFieldValue);
    const parsedTranslations = snapshot.translations.map(toSqliteTranslation);
    const parsedTemplates = snapshot.catalogTemplates.map(
      toSqliteCatalogTemplate
    );
    const parsedTemplateEntries = snapshot.catalogTemplateEntries.map(
      toSqliteCatalogTemplateEntry
    );
    const parsedBackupHistory = snapshot.backupHistory.map(
      toSqliteBackupHistory
    );

    await this.runTransaction(async () => {
      const migration = await this.connection
        .prepare("SELECT version FROM schema_migrations WHERE version = ?")
        .get<{ version: number }>([SCHEMA_VERSION]);
      if (!migration) {
        await this.connection
          .prepare(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)"
          )
          .run([SCHEMA_VERSION, new Date().toISOString()]);
      }

      // Delete children before parents to satisfy PRAGMA foreign_keys = ON
      await this.connection.exec(`
        DELETE FROM visit_media;
        DELETE FROM entry_media;
        DELETE FROM entry_tags;
        DELETE FROM field_values;
        DELETE FROM visits;
        DELETE FROM custom_fields;
        DELETE FROM collection_entries;
        DELETE FROM collections;
        DELETE FROM places;
        DELETE FROM media;
        UPDATE categories SET parent_id = NULL;
        DELETE FROM categories;
        DELETE FROM tags;
        DELETE FROM translations;
        DELETE FROM catalog_template_entries;
        DELETE FROM catalog_templates;
        DELETE FROM backup_history;
        DELETE FROM app_settings;
      `);

      // Insert parents before children to satisfy PRAGMA foreign_keys = ON
      const insertSettings = this.connection.prepare(`
        INSERT INTO app_settings (
          id, schema_version, default_checkin_radius_meters, default_accuracy_meters,
          ui_locale, last_backup_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedSettings) {
        await insertSettings.run(appSettingsValues(row));
      }

      const insertCategoryNoParent = this.connection.prepare(`
        INSERT INTO categories (id, name, parent_id, icon, created_at, updated_at, deleted_at)
        VALUES (?, ?, NULL, ?, ?, ?, ?)
      `);
      const setCategoryParent = this.connection.prepare(
        "UPDATE categories SET parent_id = ? WHERE id = ?"
      );
      for (const row of parsedCategories) {
        await insertCategoryNoParent.run([
          row.id,
          row.name,
          row.icon,
          row.created_at,
          row.updated_at,
          row.deleted_at
        ]);
      }
      for (const row of parsedCategories) {
        if (row.parent_id !== null) {
          await setCategoryParent.run([row.parent_id, row.id]);
        }
      }

      const insertTag = this.connection.prepare(`
        INSERT INTO tags (id, name, color, created_at, updated_at, deleted_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedTags) {
        await insertTag.run(tagValues(row));
      }

      const insertPlace = this.connection.prepare(`
        INSERT INTO places (
          id, name, country_code, latitude, longitude, address, timezone,
          created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedPlaces) {
        await insertPlace.run(placeValues(row));
      }

      const insertMedia = this.connection.prepare(`
        INSERT INTO media (
          id, kind, mime_type, storage_key, size_bytes, sha256,
          width, height, taken_at, exif_stripped, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedMedia) {
        await insertMedia.run(mediaValues(row));
      }

      const insertCollection = this.connection.prepare(`
        INSERT INTO collections (
          id, name, description, collection_type, category_id,
          template_id, template_version, completion_statuses, visibility,
          cover_media_id, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedCollections) {
        await insertCollection.run(collectionValues(row));
      }

      const insertEntry = this.connection.prepare(`
        INSERT INTO collection_entries (
          id, collection_id, place_id, title, description, status, attributes,
          sort_order, checkin_radius_meters, template_id, template_entry_id,
          template_version, is_user_modified, user_modified_fields, user_modified_at,
          created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedEntries) {
        await insertEntry.run(entryValues(row));
      }

      const insertVisit = this.connection.prepare(`
        INSERT INTO visits (
          id, entry_id, visited_at, timezone, checkin_method,
          latitude, longitude, accuracy, distance_to_target, notes, rating,
          created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedVisits) {
        await insertVisit.run(visitValues(row));
      }

      const insertEntryMedia = this.connection.prepare(`
        INSERT INTO entry_media (
          id, entry_id, media_id, sort_order, is_cover, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedEntryMedia) {
        await insertEntryMedia.run(entryMediaValues(row));
      }

      const insertVisitMedia = this.connection.prepare(`
        INSERT INTO visit_media (
          id, visit_id, media_id, sort_order, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedVisitMedia) {
        await insertVisitMedia.run(visitMediaValues(row));
      }

      const insertEntryTag = this.connection.prepare(`
        INSERT INTO entry_tags (id, entry_id, tag_id, created_at, updated_at, deleted_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedEntryTags) {
        await insertEntryTag.run(entryTagValues(row));
      }

      const insertCustomField = this.connection.prepare(`
        INSERT INTO custom_fields (
          id, collection_id, key, label, field_type, config, sort_order,
          created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedCustomFields) {
        await insertCustomField.run(customFieldValues(row));
      }

      const insertFieldValue = this.connection.prepare(`
        INSERT INTO field_values (
          id, entry_id, field_id, value_json, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedFieldValues) {
        await insertFieldValue.run(fieldValueValues(row));
      }

      const insertTranslation = this.connection.prepare(`
        INSERT INTO translations (
          id, owner_type, owner_id, field, locale, text, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedTranslations) {
        await insertTranslation.run(translationValues(row));
      }

      const insertTemplate = this.connection.prepare(`
        INSERT INTO catalog_templates (
          id, template_id, template_version, title, source_name, source_url,
          license, attribution, retrieved_at, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedTemplates) {
        await insertTemplate.run(catalogTemplateValues(row));
      }

      const insertTemplateEntry = this.connection.prepare(`
        INSERT INTO catalog_template_entries (
          id, template_id, template_version, template_entry_id, title, description,
          country_code, latitude, longitude, address, suggested_checkin_radius_meters,
          official_url, source_name, source_url, license, attribution, retrieved_at,
          sort_order, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedTemplateEntries) {
        await insertTemplateEntry.run(catalogTemplateEntryValues(row));
      }

      const insertBackupHistory = this.connection.prepare(`
        INSERT INTO backup_history (
          id, kind, format_version, schema_version, file_name, item_counts,
          created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of parsedBackupHistory) {
        await insertBackupHistory.run(backupHistoryValues(row));
      }
    });
  }

  async checkIntegrity(
    options?: IntegrityCheckOptions
  ): Promise<IntegrityReport> {
    const snapshot = await this.exportSnapshot({ includeDeleted: true });
    return validateDatabaseSnapshot(snapshot, options);
  }

  async close(): Promise<void> {
    await this.connection.close();
  }
}
