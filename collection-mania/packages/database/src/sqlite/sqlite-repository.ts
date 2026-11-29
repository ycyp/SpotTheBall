import Database from "better-sqlite3";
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

export interface SqliteRepositoriesOptions {
  /** SQLite file path or `":memory:"` (defaults to `":memory:"`). */
  filename?: string;
}

function activeClause(options?: ListOptions): string {
  return options?.includeDeleted ? "" : " AND deleted_at IS NULL";
}

function activeWhere(options?: ListOptions): string {
  return options?.includeDeleted ? "" : " WHERE deleted_at IS NULL";
}

/**
 * Native SQLite Repository Adapter implementing `Repositories` using `better-sqlite3`.
 *
 * - Enforces `PRAGMA foreign_keys = ON`.
 * - Uses `DATABASE_SCHEMA.md §3` DDL (`schemaVersion = 1`), including empty Phase 4/5 tables.
 * - Exposes Domain types only; booleans are stored as `0 | 1` and JSON columns as TEXT.
 */
export class SqliteRepositories implements Repositories {
  readonly db: Database.Database;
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

  constructor(optionsOrDb?: SqliteRepositoriesOptions | Database.Database) {
    if (optionsOrDb && typeof (optionsOrDb as Database.Database).prepare === "function") {
      this.db = optionsOrDb as Database.Database;
    } else {
      const filename =
        (optionsOrDb as SqliteRepositoriesOptions | undefined)?.filename ??
        ":memory:";
      this.db = new Database(filename);
    }

    this.db.pragma("foreign_keys = ON");
    this.db.exec(SQLITE_DDL_V1);

    const countMediaRefsInternal = (mediaId: UUID): MediaRefCounts => {
      const entryMediaCount = (
        this.db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM entry_media WHERE media_id = ? AND deleted_at IS NULL"
          )
          .get(mediaId) as { cnt: number }
      ).cnt;
      const visitMediaCount = (
        this.db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM visit_media WHERE media_id = ? AND deleted_at IS NULL"
          )
          .get(mediaId) as { cnt: number }
      ).cnt;
      const collectionCoversCount = (
        this.db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM collections WHERE cover_media_id = ? AND deleted_at IS NULL"
          )
          .get(mediaId) as { cnt: number }
      ).cnt;

      return {
        total: entryMediaCount + visitMediaCount + collectionCoversCount,
        entryMedia: entryMediaCount,
        visitMedia: visitMediaCount,
        collectionCovers: collectionCoversCount
      };
    };

    const insertCollectionStmt = this.db.prepare(`
      INSERT INTO collections (
        id, name, description, collection_type, category_id,
        template_id, template_version, completion_statuses, visibility,
        cover_media_id, created_at, updated_at, deleted_at
      ) VALUES (
        @id, @name, @description, @collection_type, @category_id,
        @template_id, @template_version, @completion_statuses, @visibility,
        @cover_media_id, @created_at, @updated_at, @deleted_at
      )
    `);
    const updateCollectionStmt = this.db.prepare(`
      UPDATE collections SET
        name = @name, description = @description, collection_type = @collection_type,
        category_id = @category_id, template_id = @template_id, template_version = @template_version,
        completion_statuses = @completion_statuses, visibility = @visibility,
        cover_media_id = @cover_media_id, created_at = @created_at,
        updated_at = @updated_at, deleted_at = @deleted_at
      WHERE id = @id
    `);

    this.collections = {
      getById: async (id, options) => {
        const row = this.db
          .prepare(`SELECT * FROM collections WHERE id = ?${activeClause(options)}`)
          .get(id) as SqliteCollectionRow | undefined;
        return row ? fromSqliteCollection(row) : undefined;
      },
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM collections${activeWhere(options)}`)
          .all() as SqliteCollectionRow[];
        return rows.map(fromSqliteCollection);
      },
      listByTemplateId: async (templateId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM collections WHERE template_id = ?${activeClause(options)}`
          )
          .all(templateId) as SqliteCollectionRow[];
        return rows.map(fromSqliteCollection);
      },
      create: async (entity) => {
        const row = toSqliteCollection(entity);
        insertCollectionStmt.run(row);
        return fromSqliteCollection(row);
      },
      update: async (entity) => {
        const row = toSqliteCollection(entity);
        const info = updateCollectionStmt.run(row);
        if (info.changes === 0) {
          throw new Error(`Collection not found: ${row.id}`);
        }
        return fromSqliteCollection(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE collections SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      }
    };

    const insertPlaceStmt = this.db.prepare(`
      INSERT INTO places (
        id, name, country_code, latitude, longitude, address, timezone,
        created_at, updated_at, deleted_at
      ) VALUES (
        @id, @name, @country_code, @latitude, @longitude, @address, @timezone,
        @created_at, @updated_at, @deleted_at
      )
    `);
    const updatePlaceStmt = this.db.prepare(`
      UPDATE places SET
        name = @name, country_code = @country_code, latitude = @latitude,
        longitude = @longitude, address = @address, timezone = @timezone,
        created_at = @created_at, updated_at = @updated_at, deleted_at = @deleted_at
      WHERE id = @id
    `);

    this.places = {
      getById: async (id, options) => {
        const row = this.db
          .prepare(`SELECT * FROM places WHERE id = ?${activeClause(options)}`)
          .get(id) as SqlitePlaceRow | undefined;
        return row ? fromSqlitePlace(row) : undefined;
      },
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM places${activeWhere(options)}`)
          .all() as SqlitePlaceRow[];
        return rows.map(fromSqlitePlace);
      },
      listByCountry: async (countryCode, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM places WHERE country_code = ?${activeClause(options)}`
          )
          .all(countryCode) as SqlitePlaceRow[];
        return rows.map(fromSqlitePlace);
      },
      create: async (entity) => {
        const row = toSqlitePlace(entity);
        insertPlaceStmt.run(row);
        return fromSqlitePlace(row);
      },
      update: async (entity) => {
        const row = toSqlitePlace(entity);
        const info = updatePlaceStmt.run(row);
        if (info.changes === 0) {
          throw new Error(`Place not found: ${row.id}`);
        }
        return fromSqlitePlace(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE places SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      }
    };

    const insertEntryStmt = this.db.prepare(`
      INSERT INTO collection_entries (
        id, collection_id, place_id, title, description, status, attributes,
        sort_order, checkin_radius_meters, template_id, template_entry_id,
        template_version, is_user_modified, user_modified_fields, user_modified_at,
        created_at, updated_at, deleted_at
      ) VALUES (
        @id, @collection_id, @place_id, @title, @description, @status, @attributes,
        @sort_order, @checkin_radius_meters, @template_id, @template_entry_id,
        @template_version, @is_user_modified, @user_modified_fields, @user_modified_at,
        @created_at, @updated_at, @deleted_at
      )
    `);
    const updateEntryStmt = this.db.prepare(`
      UPDATE collection_entries SET
        collection_id = @collection_id, place_id = @place_id, title = @title,
        description = @description, status = @status, attributes = @attributes,
        sort_order = @sort_order, checkin_radius_meters = @checkin_radius_meters,
        template_id = @template_id, template_entry_id = @template_entry_id,
        template_version = @template_version, is_user_modified = @is_user_modified,
        user_modified_fields = @user_modified_fields, user_modified_at = @user_modified_at,
        created_at = @created_at, updated_at = @updated_at, deleted_at = @deleted_at
      WHERE id = @id
    `);

    this.entries = {
      getById: async (id, options) => {
        const row = this.db
          .prepare(
            `SELECT * FROM collection_entries WHERE id = ?${activeClause(options)}`
          )
          .get(id) as SqliteCollectionEntryRow | undefined;
        return row ? fromSqliteCollectionEntry(row) : undefined;
      },
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM collection_entries${activeWhere(options)}`)
          .all() as SqliteCollectionEntryRow[];
        return rows.map(fromSqliteCollectionEntry);
      },
      listByCollection: async (collectionId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM collection_entries WHERE collection_id = ?${activeClause(options)} ORDER BY sort_order ASC`
          )
          .all(collectionId) as SqliteCollectionEntryRow[];
        return rows.map(fromSqliteCollectionEntry);
      },
      listByPlace: async (placeId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM collection_entries WHERE place_id = ?${activeClause(options)}`
          )
          .all(placeId) as SqliteCollectionEntryRow[];
        return rows.map(fromSqliteCollectionEntry);
      },
      listByTemplateEntryId: async (templateEntryId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM collection_entries WHERE template_entry_id = ?${activeClause(options)}`
          )
          .all(templateEntryId) as SqliteCollectionEntryRow[];
        return rows.map(fromSqliteCollectionEntry);
      },
      create: async (entity) => {
        const row = toSqliteCollectionEntry(entity);
        insertEntryStmt.run(row);
        return fromSqliteCollectionEntry(row);
      },
      update: async (entity) => {
        const row = toSqliteCollectionEntry(entity);
        const info = updateEntryStmt.run(row);
        if (info.changes === 0) {
          throw new Error(`CollectionEntry not found: ${row.id}`);
        }
        return fromSqliteCollectionEntry(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE collection_entries SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      }
    };

    const insertVisitStmt = this.db.prepare(`
      INSERT INTO visits (
        id, entry_id, visited_at, timezone, checkin_method,
        latitude, longitude, accuracy, distance_to_target, notes, rating,
        created_at, updated_at, deleted_at
      ) VALUES (
        @id, @entry_id, @visited_at, @timezone, @checkin_method,
        @latitude, @longitude, @accuracy, @distance_to_target, @notes, @rating,
        @created_at, @updated_at, @deleted_at
      )
    `);
    const updateVisitStmt = this.db.prepare(`
      UPDATE visits SET
        entry_id = @entry_id, visited_at = @visited_at, timezone = @timezone,
        checkin_method = @checkin_method, latitude = @latitude, longitude = @longitude,
        accuracy = @accuracy, distance_to_target = @distance_to_target,
        notes = @notes, rating = @rating, created_at = @created_at,
        updated_at = @updated_at, deleted_at = @deleted_at
      WHERE id = @id
    `);

    this.visits = {
      getById: async (id, options) => {
        const row = this.db
          .prepare(`SELECT * FROM visits WHERE id = ?${activeClause(options)}`)
          .get(id) as SqliteVisitRow | undefined;
        return row ? fromSqliteVisit(row) : undefined;
      },
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM visits${activeWhere(options)}`)
          .all() as SqliteVisitRow[];
        return rows.map(fromSqliteVisit);
      },
      listByEntry: async (entryId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM visits WHERE entry_id = ?${activeClause(options)} ORDER BY visited_at ASC`
          )
          .all(entryId) as SqliteVisitRow[];
        return rows.map(fromSqliteVisit);
      },
      listActiveByEntry: async (entryId) => {
        const rows = this.db
          .prepare(
            "SELECT * FROM visits WHERE entry_id = ? AND deleted_at IS NULL ORDER BY visited_at ASC"
          )
          .all(entryId) as SqliteVisitRow[];
        return rows.map(fromSqliteVisit);
      },
      isEntryVisited: async (entryId) => {
        const row = this.db
          .prepare(
            "SELECT 1 AS hit FROM visits WHERE entry_id = ? AND deleted_at IS NULL LIMIT 1"
          )
          .get(entryId) as { hit: number } | undefined;
        return Boolean(row);
      },
      create: async (entity) => {
        const row = toSqliteVisit(entity);
        insertVisitStmt.run(row);
        return fromSqliteVisit(row);
      },
      update: async (entity) => {
        const row = toSqliteVisit(entity);
        const info = updateVisitStmt.run(row);
        if (info.changes === 0) {
          throw new Error(`Visit not found: ${row.id}`);
        }
        return fromSqliteVisit(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE visits SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      }
    };

    const insertMediaStmt = this.db.prepare(`
      INSERT INTO media (
        id, kind, mime_type, storage_key, size_bytes, sha256,
        width, height, taken_at, exif_stripped, created_at, updated_at, deleted_at
      ) VALUES (
        @id, @kind, @mime_type, @storage_key, @size_bytes, @sha256,
        @width, @height, @taken_at, @exif_stripped, @created_at, @updated_at, @deleted_at
      )
    `);
    const updateMediaStmt = this.db.prepare(`
      UPDATE media SET
        kind = @kind, mime_type = @mime_type, storage_key = @storage_key,
        size_bytes = @size_bytes, sha256 = @sha256, width = @width, height = @height,
        taken_at = @taken_at, exif_stripped = @exif_stripped,
        created_at = @created_at, updated_at = @updated_at, deleted_at = @deleted_at
      WHERE id = @id
    `);

    this.media = {
      getById: async (id, options) => {
        const row = this.db
          .prepare(`SELECT * FROM media WHERE id = ?${activeClause(options)}`)
          .get(id) as SqliteMediaRow | undefined;
        return row ? fromSqliteMedia(row) : undefined;
      },
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM media${activeWhere(options)}`)
          .all() as SqliteMediaRow[];
        return rows.map(fromSqliteMedia);
      },
      getByStorageKey: async (storageKey, options) => {
        const row = this.db
          .prepare(
            `SELECT * FROM media WHERE storage_key = ?${activeClause(options)}`
          )
          .get(storageKey) as SqliteMediaRow | undefined;
        return row ? fromSqliteMedia(row) : undefined;
      },
      listBySha256: async (sha256, options) => {
        const rows = this.db
          .prepare(`SELECT * FROM media WHERE sha256 = ?${activeClause(options)}`)
          .all(sha256) as SqliteMediaRow[];
        return rows.map(fromSqliteMedia);
      },
      create: async (entity) => {
        const row = toSqliteMedia(entity);
        insertMediaStmt.run(row);
        return fromSqliteMedia(row);
      },
      update: async (entity) => {
        const row = toSqliteMedia(entity);
        const info = updateMediaStmt.run(row);
        if (info.changes === 0) {
          throw new Error(`Media not found: ${row.id}`);
        }
        return fromSqliteMedia(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE media SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      },
      countActiveRefs: async (mediaId) => countMediaRefsInternal(mediaId),
      softDeleteIfUnreferenced: async (
        mediaId,
        deletedAt = new Date().toISOString()
      ): Promise<MediaDeleteResult> => {
        return this.runTransaction(async () => {
          const refs = countMediaRefsInternal(mediaId);
          if (refs.total > 0) {
            return { deleted: false, remainingRefs: refs.total };
          }
          const deleted = await this.media.softDelete(mediaId, deletedAt);
          return { deleted, remainingRefs: 0 };
        });
      }
    };

    const insertEntryMediaStmt = this.db.prepare(`
      INSERT INTO entry_media (
        id, entry_id, media_id, sort_order, is_cover, created_at, updated_at, deleted_at
      ) VALUES (
        @id, @entry_id, @media_id, @sort_order, @is_cover, @created_at, @updated_at, @deleted_at
      )
    `);

    this.entryMedia = {
      getById: async (id, options) => {
        const row = this.db
          .prepare(
            `SELECT * FROM entry_media WHERE id = ?${activeClause(options)}`
          )
          .get(id) as SqliteEntryMediaRow | undefined;
        return row ? fromSqliteEntryMedia(row) : undefined;
      },
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM entry_media${activeWhere(options)}`)
          .all() as SqliteEntryMediaRow[];
        return rows.map(fromSqliteEntryMedia);
      },
      listByEntry: async (entryId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM entry_media WHERE entry_id = ?${activeClause(options)} ORDER BY sort_order ASC`
          )
          .all(entryId) as SqliteEntryMediaRow[];
        return rows.map(fromSqliteEntryMedia);
      },
      listByMedia: async (mediaId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM entry_media WHERE media_id = ?${activeClause(options)}`
          )
          .all(mediaId) as SqliteEntryMediaRow[];
        return rows.map(fromSqliteEntryMedia);
      },
      link: async (entryMedia) => {
        const row = toSqliteEntryMedia(entryMedia);
        const mediaRow = this.db
          .prepare("SELECT deleted_at FROM media WHERE id = ?")
          .get(row.media_id) as { deleted_at: string | null } | undefined;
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
        insertEntryMediaStmt.run(row);
        return fromSqliteEntryMedia(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE entry_media SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      },
      softDeleteByEntry: async (entryId, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE entry_media SET deleted_at = ?, updated_at = ? WHERE entry_id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, entryId);
        return info.changes;
      },
      countRefs: async (mediaId) => countMediaRefsInternal(mediaId).total
    };

    const insertVisitMediaStmt = this.db.prepare(`
      INSERT INTO visit_media (
        id, visit_id, media_id, sort_order, created_at, updated_at, deleted_at
      ) VALUES (
        @id, @visit_id, @media_id, @sort_order, @created_at, @updated_at, @deleted_at
      )
    `);

    this.visitMedia = {
      getById: async (id, options) => {
        const row = this.db
          .prepare(
            `SELECT * FROM visit_media WHERE id = ?${activeClause(options)}`
          )
          .get(id) as SqliteVisitMediaRow | undefined;
        return row ? fromSqliteVisitMedia(row) : undefined;
      },
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM visit_media${activeWhere(options)}`)
          .all() as SqliteVisitMediaRow[];
        return rows.map(fromSqliteVisitMedia);
      },
      listByVisit: async (visitId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM visit_media WHERE visit_id = ?${activeClause(options)} ORDER BY sort_order ASC`
          )
          .all(visitId) as SqliteVisitMediaRow[];
        return rows.map(fromSqliteVisitMedia);
      },
      listByMedia: async (mediaId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM visit_media WHERE media_id = ?${activeClause(options)}`
          )
          .all(mediaId) as SqliteVisitMediaRow[];
        return rows.map(fromSqliteVisitMedia);
      },
      link: async (visitMedia) => {
        const row = toSqliteVisitMedia(visitMedia);
        const mediaRow = this.db
          .prepare("SELECT deleted_at FROM media WHERE id = ?")
          .get(row.media_id) as { deleted_at: string | null } | undefined;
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
        insertVisitMediaStmt.run(row);
        return fromSqliteVisitMedia(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE visit_media SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      },
      softDeleteByVisit: async (visitId, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE visit_media SET deleted_at = ?, updated_at = ? WHERE visit_id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, visitId);
        return info.changes;
      }
    };

    const insertCategoryStmt = this.db.prepare(`
      INSERT INTO categories (id, name, parent_id, icon, created_at, updated_at, deleted_at)
      VALUES (@id, @name, @parent_id, @icon, @created_at, @updated_at, @deleted_at)
    `);
    const updateCategoryStmt = this.db.prepare(`
      UPDATE categories SET
        name = @name, parent_id = @parent_id, icon = @icon,
        created_at = @created_at, updated_at = @updated_at, deleted_at = @deleted_at
      WHERE id = @id
    `);

    this.categories = {
      getById: async (id, options) => {
        const row = this.db
          .prepare(
            `SELECT * FROM categories WHERE id = ?${activeClause(options)}`
          )
          .get(id) as SqliteCategoryRow | undefined;
        return row ? fromSqliteCategory(row) : undefined;
      },
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM categories${activeWhere(options)}`)
          .all() as SqliteCategoryRow[];
        return rows.map(fromSqliteCategory);
      },
      create: async (entity) => {
        const row = toSqliteCategory(entity);
        insertCategoryStmt.run(row);
        return fromSqliteCategory(row);
      },
      update: async (entity) => {
        const row = toSqliteCategory(entity);
        const info = updateCategoryStmt.run(row);
        if (info.changes === 0) {
          throw new Error(`Category not found: ${row.id}`);
        }
        return fromSqliteCategory(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE categories SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      }
    };

    const insertTagStmt = this.db.prepare(`
      INSERT INTO tags (id, name, color, created_at, updated_at, deleted_at)
      VALUES (@id, @name, @color, @created_at, @updated_at, @deleted_at)
    `);
    const updateTagStmt = this.db.prepare(`
      UPDATE tags SET
        name = @name, color = @color, created_at = @created_at,
        updated_at = @updated_at, deleted_at = @deleted_at
      WHERE id = @id
    `);

    this.tags = {
      getById: async (id, options) => {
        const row = this.db
          .prepare(`SELECT * FROM tags WHERE id = ?${activeClause(options)}`)
          .get(id) as SqliteTagRow | undefined;
        return row ? fromSqliteTag(row) : undefined;
      },
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM tags${activeWhere(options)}`)
          .all() as SqliteTagRow[];
        return rows.map(fromSqliteTag);
      },
      create: async (entity) => {
        const row = toSqliteTag(entity);
        insertTagStmt.run(row);
        return fromSqliteTag(row);
      },
      update: async (entity) => {
        const row = toSqliteTag(entity);
        const info = updateTagStmt.run(row);
        if (info.changes === 0) {
          throw new Error(`Tag not found: ${row.id}`);
        }
        return fromSqliteTag(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE tags SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      }
    };

    const upsertEntryTagStmt = this.db.prepare(`
      INSERT INTO entry_tags (id, entry_id, tag_id, created_at, updated_at, deleted_at)
      VALUES (@id, @entry_id, @tag_id, @created_at, @updated_at, @deleted_at)
      ON CONFLICT(id) DO UPDATE SET
        entry_id = excluded.entry_id, tag_id = excluded.tag_id,
        created_at = excluded.created_at, updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
    `);

    this.entryTags = {
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM entry_tags${activeWhere(options)}`)
          .all() as SqliteEntryTagRow[];
        return rows.map(fromSqliteEntryTag);
      },
      listByEntry: async (entryId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM entry_tags WHERE entry_id = ?${activeClause(options)}`
          )
          .all(entryId) as SqliteEntryTagRow[];
        return rows.map(fromSqliteEntryTag);
      },
      link: async (entryTag) => {
        const row = toSqliteEntryTag(entryTag);
        const existing = this.db
          .prepare(
            "SELECT * FROM entry_tags WHERE entry_id = ? AND tag_id = ?"
          )
          .get(row.entry_id, row.tag_id) as SqliteEntryTagRow | undefined;
        if (existing && existing.deleted_at === null && existing.id !== row.id) {
          throw new Error(
            `Unique constraint violation: entry ${row.entry_id} already linked to tag ${row.tag_id}`
          );
        }
        if (existing && existing.deleted_at !== null && existing.id !== row.id) {
          this.db.prepare("DELETE FROM entry_tags WHERE id = ?").run(existing.id);
        }
        upsertEntryTagStmt.run(row);
        return fromSqliteEntryTag(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE entry_tags SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      },
      softDeleteByEntry: async (entryId, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE entry_tags SET deleted_at = ?, updated_at = ? WHERE entry_id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, entryId);
        return info.changes;
      }
    };

    const insertCustomFieldStmt = this.db.prepare(`
      INSERT INTO custom_fields (
        id, collection_id, key, label, field_type, config, sort_order,
        created_at, updated_at, deleted_at
      ) VALUES (
        @id, @collection_id, @key, @label, @field_type, @config, @sort_order,
        @created_at, @updated_at, @deleted_at
      )
    `);
    const updateCustomFieldStmt = this.db.prepare(`
      UPDATE custom_fields SET
        collection_id = @collection_id, key = @key, label = @label,
        field_type = @field_type, config = @config, sort_order = @sort_order,
        created_at = @created_at, updated_at = @updated_at, deleted_at = @deleted_at
      WHERE id = @id
    `);

    this.customFields = {
      getById: async (id, options) => {
        const row = this.db
          .prepare(
            `SELECT * FROM custom_fields WHERE id = ?${activeClause(options)}`
          )
          .get(id) as SqliteCustomFieldRow | undefined;
        return row ? fromSqliteCustomField(row) : undefined;
      },
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM custom_fields${activeWhere(options)}`)
          .all() as SqliteCustomFieldRow[];
        return rows.map(fromSqliteCustomField);
      },
      listByCollection: async (collectionId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM custom_fields WHERE collection_id = ?${activeClause(options)} ORDER BY sort_order ASC`
          )
          .all(collectionId) as SqliteCustomFieldRow[];
        return rows.map(fromSqliteCustomField);
      },
      create: async (entity) => {
        const row = toSqliteCustomField(entity);
        insertCustomFieldStmt.run(row);
        return fromSqliteCustomField(row);
      },
      update: async (entity) => {
        const row = toSqliteCustomField(entity);
        const info = updateCustomFieldStmt.run(row);
        if (info.changes === 0) {
          throw new Error(`CustomField not found: ${row.id}`);
        }
        return fromSqliteCustomField(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE custom_fields SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      }
    };

    const upsertFieldValueStmt = this.db.prepare(`
      INSERT INTO field_values (
        id, entry_id, field_id, value_json, created_at, updated_at, deleted_at
      ) VALUES (
        @id, @entry_id, @field_id, @value_json, @created_at, @updated_at, @deleted_at
      )
      ON CONFLICT(id) DO UPDATE SET
        entry_id = excluded.entry_id, field_id = excluded.field_id,
        value_json = excluded.value_json, created_at = excluded.created_at,
        updated_at = excluded.updated_at, deleted_at = excluded.deleted_at
    `);

    this.fieldValues = {
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM field_values${activeWhere(options)}`)
          .all() as SqliteFieldValueRow[];
        return rows.map(fromSqliteFieldValue);
      },
      listByEntry: async (entryId, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM field_values WHERE entry_id = ?${activeClause(options)}`
          )
          .all(entryId) as SqliteFieldValueRow[];
        return rows.map(fromSqliteFieldValue);
      },
      upsert: async (fieldValue) => {
        const parsedRow = toSqliteFieldValue(fieldValue);
        const existing = this.db
          .prepare(
            "SELECT * FROM field_values WHERE entry_id = ? AND field_id = ?"
          )
          .get(parsedRow.entry_id, parsedRow.field_id) as
          | SqliteFieldValueRow
          | undefined;
        if (existing && existing.id !== parsedRow.id) {
          const merged: FieldValue = {
            ...fromSqliteFieldValue(parsedRow),
            id: existing.id,
            createdAt: existing.created_at
          };
          const mergedRow = toSqliteFieldValue(merged);
          upsertFieldValueStmt.run(mergedRow);
          return fromSqliteFieldValue(mergedRow);
        }
        upsertFieldValueStmt.run(parsedRow);
        return fromSqliteFieldValue(parsedRow);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE field_values SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      },
      softDeleteByEntry: async (entryId, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE field_values SET deleted_at = ?, updated_at = ? WHERE entry_id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, entryId);
        return info.changes;
      }
    };

    const upsertTranslationStmt = this.db.prepare(`
      INSERT INTO translations (
        id, owner_type, owner_id, field, locale, text, created_at, updated_at, deleted_at
      ) VALUES (
        @id, @owner_type, @owner_id, @field, @locale, @text, @created_at, @updated_at, @deleted_at
      )
      ON CONFLICT(id) DO UPDATE SET
        owner_type = excluded.owner_type, owner_id = excluded.owner_id,
        field = excluded.field, locale = excluded.locale, text = excluded.text,
        created_at = excluded.created_at, updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
    `);

    this.translations = {
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM translations${activeWhere(options)}`)
          .all() as SqliteTranslationRow[];
        return rows.map(fromSqliteTranslation);
      },
      listByOwner: async (
        ownerType: TranslationOwnerType,
        ownerId: string,
        options?: ListOptions
      ) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM translations WHERE owner_type = ? AND owner_id = ?${activeClause(options)}`
          )
          .all(ownerType, ownerId) as SqliteTranslationRow[];
        return rows.map(fromSqliteTranslation);
      },
      upsert: async (translation) => {
        const parsedRow = toSqliteTranslation(translation);
        const existing = this.db
          .prepare(
            "SELECT * FROM translations WHERE owner_type = ? AND owner_id = ? AND field = ? AND locale = ?"
          )
          .get(
            parsedRow.owner_type,
            parsedRow.owner_id,
            parsedRow.field,
            parsedRow.locale
          ) as SqliteTranslationRow | undefined;
        if (existing && existing.id !== parsedRow.id) {
          const merged: Translation = {
            ...fromSqliteTranslation(parsedRow),
            id: existing.id,
            createdAt: existing.created_at
          };
          const mergedRow = toSqliteTranslation(merged);
          upsertTranslationStmt.run(mergedRow);
          return fromSqliteTranslation(mergedRow);
        }
        upsertTranslationStmt.run(parsedRow);
        return fromSqliteTranslation(parsedRow);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const info = this.db
          .prepare(
            "UPDATE translations SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
          )
          .run(deletedAt, deletedAt, id);
        return info.changes > 0;
      }
    };

    const upsertCatalogTemplateStmt = this.db.prepare(`
      INSERT INTO catalog_templates (
        id, template_id, template_version, title, source_name, source_url,
        license, attribution, retrieved_at, created_at, updated_at, deleted_at
      ) VALUES (
        @id, @template_id, @template_version, @title, @source_name, @source_url,
        @license, @attribution, @retrieved_at, @created_at, @updated_at, @deleted_at
      )
      ON CONFLICT(id) DO UPDATE SET
        template_id = excluded.template_id, template_version = excluded.template_version,
        title = excluded.title, source_name = excluded.source_name, source_url = excluded.source_url,
        license = excluded.license, attribution = excluded.attribution,
        retrieved_at = excluded.retrieved_at, created_at = excluded.created_at,
        updated_at = excluded.updated_at, deleted_at = excluded.deleted_at
    `);
    const upsertCatalogTemplateEntryStmt = this.db.prepare(`
      INSERT INTO catalog_template_entries (
        id, template_id, template_version, template_entry_id, title, description,
        country_code, latitude, longitude, address, suggested_checkin_radius_meters,
        official_url, source_name, source_url, license, attribution, retrieved_at,
        sort_order, created_at, updated_at, deleted_at
      ) VALUES (
        @id, @template_id, @template_version, @template_entry_id, @title, @description,
        @country_code, @latitude, @longitude, @address, @suggested_checkin_radius_meters,
        @official_url, @source_name, @source_url, @license, @attribution, @retrieved_at,
        @sort_order, @created_at, @updated_at, @deleted_at
      )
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
    `);

    this.catalogTemplates = {
      list: async (options) => {
        const rows = this.db
          .prepare(`SELECT * FROM catalog_templates${activeWhere(options)}`)
          .all() as SqliteCatalogTemplateRow[];
        return rows.map(fromSqliteCatalogTemplate);
      },
      getByTemplateVersion: async (templateId, templateVersion, options) => {
        const row = this.db
          .prepare(
            `SELECT * FROM catalog_templates WHERE template_id = ? AND template_version = ?${activeClause(options)}`
          )
          .get(templateId, templateVersion) as
          | SqliteCatalogTemplateRow
          | undefined;
        return row ? fromSqliteCatalogTemplate(row) : undefined;
      },
      upsert: async (template) => {
        const row = toSqliteCatalogTemplate(template);
        const existing = this.db
          .prepare(
            "SELECT id FROM catalog_templates WHERE template_id = ? AND template_version = ?"
          )
          .get(row.template_id, row.template_version) as
          | { id: string }
          | undefined;
        if (existing && existing.id !== row.id) {
          this.db
            .prepare("DELETE FROM catalog_templates WHERE id = ?")
            .run(existing.id);
        }
        upsertCatalogTemplateStmt.run(row);
        return fromSqliteCatalogTemplate(row);
      },
      listEntries: async (templateId, templateVersion, options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM catalog_template_entries WHERE template_id = ? AND template_version = ?${activeClause(options)} ORDER BY sort_order ASC`
          )
          .all(templateId, templateVersion) as SqliteCatalogTemplateEntryRow[];
        return rows.map(fromSqliteCatalogTemplateEntry);
      },
      upsertEntries: async (entries) => {
        const rows = entries.map(toSqliteCatalogTemplateEntry);
        await this.runTransaction(async () => {
          for (const row of rows) {
            const existing = this.db
              .prepare(
                "SELECT id FROM catalog_template_entries WHERE template_id = ? AND template_version = ? AND template_entry_id = ?"
              )
              .get(
                row.template_id,
                row.template_version,
                row.template_entry_id
              ) as { id: string } | undefined;
            if (existing && existing.id !== row.id) {
              this.db
                .prepare("DELETE FROM catalog_template_entries WHERE id = ?")
                .run(existing.id);
            }
            upsertCatalogTemplateEntryStmt.run(row);
          }
        });
      }
    };

    const insertBackupHistoryStmt = this.db.prepare(`
      INSERT INTO backup_history (
        id, kind, format_version, schema_version, file_name, item_counts,
        created_at, updated_at, deleted_at
      ) VALUES (
        @id, @kind, @format_version, @schema_version, @file_name, @item_counts,
        @created_at, @updated_at, @deleted_at
      )
    `);

    this.backupHistory = {
      list: async (options) => {
        const rows = this.db
          .prepare(
            `SELECT * FROM backup_history${activeWhere(options)} ORDER BY created_at DESC`
          )
          .all() as SqliteBackupHistoryRow[];
        return rows.map(fromSqliteBackupHistory);
      },
      create: async (record) => {
        const row = toSqliteBackupHistory(record);
        insertBackupHistoryStmt.run(row);
        return fromSqliteBackupHistory(row);
      }
    };

    const upsertAppSettingsStmt = this.db.prepare(`
      INSERT INTO app_settings (
        id, schema_version, default_checkin_radius_meters, default_accuracy_meters,
        ui_locale, last_backup_at, created_at, updated_at
      ) VALUES (
        @id, @schema_version, @default_checkin_radius_meters, @default_accuracy_meters,
        @ui_locale, @last_backup_at, @created_at, @updated_at
      )
      ON CONFLICT(id) DO UPDATE SET
        schema_version = excluded.schema_version,
        default_checkin_radius_meters = excluded.default_checkin_radius_meters,
        default_accuracy_meters = excluded.default_accuracy_meters,
        ui_locale = excluded.ui_locale,
        last_backup_at = excluded.last_backup_at,
        created_at = excluded.created_at,
        updated_at = excluded.updated_at
    `);

    this.settings = {
      get: async () => {
        const existing = this.db
          .prepare("SELECT * FROM app_settings WHERE id = ?")
          .get(APP_SETTINGS_ID) as SqliteAppSettingsRow | undefined;
        if (existing) {
          return fromSqliteAppSettings(existing);
        }
        await this.initialize();
        const initialized = this.db
          .prepare("SELECT * FROM app_settings WHERE id = ?")
          .get(APP_SETTINGS_ID) as SqliteAppSettingsRow | undefined;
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
        upsertAppSettingsStmt.run(nextRow);
        return fromSqliteAppSettings(nextRow);
      }
    };
  }

  private listAppliedMigrationsSync(): SchemaMigrationRecord[] {
    const rows = this.db
      .prepare(
        "SELECT version, applied_at FROM schema_migrations ORDER BY version ASC"
      )
      .all() as Array<{ version: number; applied_at: string }>;
    return rows.map((r) => ({ version: r.version, appliedAt: r.applied_at }));
  }

  async runMigrations(
    now: ISODateTime = new Date().toISOString()
  ): Promise<MigrationRunResult> {
    return this.runTransaction(async () =>
      runSchemaMigrations(
        {
          listAppliedMigrations: async () => this.listAppliedMigrationsSync(),
          recordMigration: async (record) => {
            this.db
              .prepare(
                "INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)"
              )
              .run(record.version, record.appliedAt);
          }
        },
        { now }
      )
    );
  }

  async initialize(): Promise<void> {
    const now = new Date().toISOString();
    await this.runTransaction(async () => {
      await runSchemaMigrations(
        {
          listAppliedMigrations: async () => this.listAppliedMigrationsSync(),
          recordMigration: async (record) => {
            this.db
              .prepare(
                "INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)"
              )
              .run(record.version, record.appliedAt);
          }
        },
        { now }
      );

      const existing = this.db
        .prepare("SELECT id FROM app_settings WHERE id = ?")
        .get(APP_SETTINGS_ID) as { id: string } | undefined;
      if (!existing) {
        const row = toSqliteAppSettings(createDefaultAppSettings(now));
        this.db
          .prepare(`
            INSERT INTO app_settings (
              id, schema_version, default_checkin_radius_meters, default_accuracy_meters,
              ui_locale, last_backup_at, created_at, updated_at
            ) VALUES (
              @id, @schema_version, @default_checkin_radius_meters, @default_accuracy_meters,
              @ui_locale, @last_backup_at, @created_at, @updated_at
            )
          `)
          .run(row);
      }
    });
  }

  async getSchemaVersion(): Promise<number> {
    const migrations = this.listAppliedMigrationsSync();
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
    const isOuter = this.txDepth === 0;
    const savepointName = `sp_${this.txDepth}`;
    this.txDepth += 1;

    if (isOuter) {
      this.db.exec("BEGIN IMMEDIATE");
    } else {
      this.db.exec(`SAVEPOINT ${savepointName}`);
    }

    try {
      const result = await fn();
      if (isOuter) {
        this.db.exec("COMMIT");
      } else {
        this.db.exec(`RELEASE SAVEPOINT ${savepointName}`);
      }
      return result;
    } catch (error) {
      if (isOuter) {
        if (this.db.inTransaction) {
          this.db.exec("ROLLBACK");
        }
      } else {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${savepointName}`);
        this.db.exec(`RELEASE SAVEPOINT ${savepointName}`);
      }
      throw error;
    } finally {
      this.txDepth -= 1;
    }
  }

  async exportSnapshot(options: ListOptions = {}): Promise<DatabaseSnapshot> {
    await this.initialize();
    const appSettings = (
      this.db.prepare("SELECT * FROM app_settings").all() as SqliteAppSettingsRow[]
    ).map(fromSqliteAppSettings);
    const catalogTemplateEntries = (
      this.db
        .prepare(`SELECT * FROM catalog_template_entries${activeWhere(options)}`)
        .all() as SqliteCatalogTemplateEntryRow[]
    ).map(fromSqliteCatalogTemplateEntry);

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
      appSettings,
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
      catalogTemplateEntries,
      backupHistory
    };
  }

  async replaceAllData(snapshot: DatabaseSnapshot): Promise<void> {
    const report = validateDatabaseSnapshot(snapshot);
    if (!report.ok) {
      const details = report.issues.map((i) => i.message).join("; ");
      throw new Error(`Snapshot integrity check failed: ${details}`);
    }

    const parsedSettings = snapshot.appSettings.map(toSqliteAppSettings);
    const parsedCollections = snapshot.collections.map(toSqliteCollection);
    const parsedPlaces = snapshot.places.map(toSqlitePlace);
    const parsedEntries = snapshot.collectionEntries.map(toSqliteCollectionEntry);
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
    const parsedTemplates = snapshot.catalogTemplates.map(toSqliteCatalogTemplate);
    const parsedTemplateEntries = snapshot.catalogTemplateEntries.map(
      toSqliteCatalogTemplateEntry
    );
    const parsedBackupHistory = snapshot.backupHistory.map(toSqliteBackupHistory);

    await this.runTransaction(async () => {
      const migration = this.db
        .prepare("SELECT version FROM schema_migrations WHERE version = ?")
        .get(SCHEMA_VERSION) as { version: number } | undefined;
      if (!migration) {
        this.db
          .prepare(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)"
          )
          .run(SCHEMA_VERSION, new Date().toISOString());
      }

      // Delete children before parents to satisfy PRAGMA foreign_keys = ON
      this.db.exec(`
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
      const insertSettings = this.db.prepare(`
        INSERT INTO app_settings (
          id, schema_version, default_checkin_radius_meters, default_accuracy_meters,
          ui_locale, last_backup_at, created_at, updated_at
        ) VALUES (
          @id, @schema_version, @default_checkin_radius_meters, @default_accuracy_meters,
          @ui_locale, @last_backup_at, @created_at, @updated_at
        )
      `);
      for (const row of parsedSettings) insertSettings.run(row);

      // Two-pass category insert handles arbitrary self-referencing parent_id trees cleanly
      const insertCategoryNoParent = this.db.prepare(`
        INSERT INTO categories (id, name, parent_id, icon, created_at, updated_at, deleted_at)
        VALUES (@id, @name, NULL, @icon, @created_at, @updated_at, @deleted_at)
      `);
      const setCategoryParent = this.db.prepare(
        "UPDATE categories SET parent_id = @parent_id WHERE id = @id"
      );
      for (const row of parsedCategories) insertCategoryNoParent.run(row);
      for (const row of parsedCategories) {
        if (row.parent_id !== null) {
          setCategoryParent.run({ id: row.id, parent_id: row.parent_id });
        }
      }

      const insertTag = this.db.prepare(`
        INSERT INTO tags (id, name, color, created_at, updated_at, deleted_at)
        VALUES (@id, @name, @color, @created_at, @updated_at, @deleted_at)
      `);
      for (const row of parsedTags) insertTag.run(row);

      const insertPlace = this.db.prepare(`
        INSERT INTO places (
          id, name, country_code, latitude, longitude, address, timezone,
          created_at, updated_at, deleted_at
        ) VALUES (
          @id, @name, @country_code, @latitude, @longitude, @address, @timezone,
          @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedPlaces) insertPlace.run(row);

      const insertMedia = this.db.prepare(`
        INSERT INTO media (
          id, kind, mime_type, storage_key, size_bytes, sha256,
          width, height, taken_at, exif_stripped, created_at, updated_at, deleted_at
        ) VALUES (
          @id, @kind, @mime_type, @storage_key, @size_bytes, @sha256,
          @width, @height, @taken_at, @exif_stripped, @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedMedia) insertMedia.run(row);

      const insertCollection = this.db.prepare(`
        INSERT INTO collections (
          id, name, description, collection_type, category_id,
          template_id, template_version, completion_statuses, visibility,
          cover_media_id, created_at, updated_at, deleted_at
        ) VALUES (
          @id, @name, @description, @collection_type, @category_id,
          @template_id, @template_version, @completion_statuses, @visibility,
          @cover_media_id, @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedCollections) insertCollection.run(row);

      const insertEntry = this.db.prepare(`
        INSERT INTO collection_entries (
          id, collection_id, place_id, title, description, status, attributes,
          sort_order, checkin_radius_meters, template_id, template_entry_id,
          template_version, is_user_modified, user_modified_fields, user_modified_at,
          created_at, updated_at, deleted_at
        ) VALUES (
          @id, @collection_id, @place_id, @title, @description, @status, @attributes,
          @sort_order, @checkin_radius_meters, @template_id, @template_entry_id,
          @template_version, @is_user_modified, @user_modified_fields, @user_modified_at,
          @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedEntries) insertEntry.run(row);

      const insertVisit = this.db.prepare(`
        INSERT INTO visits (
          id, entry_id, visited_at, timezone, checkin_method,
          latitude, longitude, accuracy, distance_to_target, notes, rating,
          created_at, updated_at, deleted_at
        ) VALUES (
          @id, @entry_id, @visited_at, @timezone, @checkin_method,
          @latitude, @longitude, @accuracy, @distance_to_target, @notes, @rating,
          @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedVisits) insertVisit.run(row);

      const insertEntryMedia = this.db.prepare(`
        INSERT INTO entry_media (
          id, entry_id, media_id, sort_order, is_cover, created_at, updated_at, deleted_at
        ) VALUES (
          @id, @entry_id, @media_id, @sort_order, @is_cover, @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedEntryMedia) insertEntryMedia.run(row);

      const insertVisitMedia = this.db.prepare(`
        INSERT INTO visit_media (
          id, visit_id, media_id, sort_order, created_at, updated_at, deleted_at
        ) VALUES (
          @id, @visit_id, @media_id, @sort_order, @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedVisitMedia) insertVisitMedia.run(row);

      const insertEntryTag = this.db.prepare(`
        INSERT INTO entry_tags (id, entry_id, tag_id, created_at, updated_at, deleted_at)
        VALUES (@id, @entry_id, @tag_id, @created_at, @updated_at, @deleted_at)
      `);
      for (const row of parsedEntryTags) insertEntryTag.run(row);

      const insertCustomField = this.db.prepare(`
        INSERT INTO custom_fields (
          id, collection_id, key, label, field_type, config, sort_order,
          created_at, updated_at, deleted_at
        ) VALUES (
          @id, @collection_id, @key, @label, @field_type, @config, @sort_order,
          @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedCustomFields) insertCustomField.run(row);

      const insertFieldValue = this.db.prepare(`
        INSERT INTO field_values (
          id, entry_id, field_id, value_json, created_at, updated_at, deleted_at
        ) VALUES (
          @id, @entry_id, @field_id, @value_json, @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedFieldValues) insertFieldValue.run(row);

      const insertTranslation = this.db.prepare(`
        INSERT INTO translations (
          id, owner_type, owner_id, field, locale, text, created_at, updated_at, deleted_at
        ) VALUES (
          @id, @owner_type, @owner_id, @field, @locale, @text, @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedTranslations) insertTranslation.run(row);

      const insertTemplate = this.db.prepare(`
        INSERT INTO catalog_templates (
          id, template_id, template_version, title, source_name, source_url,
          license, attribution, retrieved_at, created_at, updated_at, deleted_at
        ) VALUES (
          @id, @template_id, @template_version, @title, @source_name, @source_url,
          @license, @attribution, @retrieved_at, @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedTemplates) insertTemplate.run(row);

      const insertTemplateEntry = this.db.prepare(`
        INSERT INTO catalog_template_entries (
          id, template_id, template_version, template_entry_id, title, description,
          country_code, latitude, longitude, address, suggested_checkin_radius_meters,
          official_url, source_name, source_url, license, attribution, retrieved_at,
          sort_order, created_at, updated_at, deleted_at
        ) VALUES (
          @id, @template_id, @template_version, @template_entry_id, @title, @description,
          @country_code, @latitude, @longitude, @address, @suggested_checkin_radius_meters,
          @official_url, @source_name, @source_url, @license, @attribution, @retrieved_at,
          @sort_order, @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedTemplateEntries) insertTemplateEntry.run(row);

      const insertBackupHistory = this.db.prepare(`
        INSERT INTO backup_history (
          id, kind, format_version, schema_version, file_name, item_counts,
          created_at, updated_at, deleted_at
        ) VALUES (
          @id, @kind, @format_version, @schema_version, @file_name, @item_counts,
          @created_at, @updated_at, @deleted_at
        )
      `);
      for (const row of parsedBackupHistory) insertBackupHistory.run(row);
    });
  }

  async checkIntegrity(
    options?: IntegrityCheckOptions
  ): Promise<IntegrityReport> {
    const snapshot = await this.exportSnapshot({ includeDeleted: true });
    return validateDatabaseSnapshot(snapshot, options);
  }

  async close(): Promise<void> {
    if (this.db.open) {
      this.db.close();
    }
  }
}

export function createSqliteRepositories(
  options?: SqliteRepositoriesOptions
): SqliteRepositories {
  return new SqliteRepositories(options);
}
