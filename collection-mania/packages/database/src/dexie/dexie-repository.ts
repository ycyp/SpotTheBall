import {
  APP_SETTINGS_ID,
  SCHEMA_VERSION,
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
  type ISODateTime,
  type Media,
  type Place,
  type Tag,
  type Translation,
  type TranslationOwnerType,
  type UUID,
  type Visit,
  type VisitMedia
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
  TagRepository,
  TranslationRepository,
  VisitMediaRepository,
  VisitRepository
} from "../repositories.js";
import {
  fromDexieCollectionEntry,
  fromDexieEntryMedia,
  fromDexieMedia,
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
  parseVisitMedia,
  toDexieCollectionEntry,
  toDexieEntryMedia,
  toDexieMedia
} from "./mappers.js";
import {
  CollectboxDexie,
  type CollectboxDexieOptions
} from "./schema.js";

function filterActive<T extends { deletedAt?: ISODateTime }>(
  items: T[],
  options?: ListOptions
): T[] {
  return options?.includeDeleted
    ? items
    : items.filter((item) => !item.deletedAt);
}

function maybeFilterSingle<T extends { deletedAt?: ISODateTime }>(
  item: T | undefined,
  options?: ListOptions
): T | undefined {
  if (!item) {
    return undefined;
  }
  if (!options?.includeDeleted && item.deletedAt) {
    return undefined;
  }
  return item;
}

export class DexieRepositories implements Repositories {
  readonly db: CollectboxDexie;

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

  constructor(dbOrOptions?: CollectboxDexie | CollectboxDexieOptions) {
    this.db =
      dbOrOptions instanceof CollectboxDexie
        ? dbOrOptions
        : new CollectboxDexie(dbOrOptions);

    this.collections = {
      getById: async (id, options) =>
        maybeFilterSingle(await this.db.collections.get(id), options),
      list: async (options) =>
        filterActive(await this.db.collections.toArray(), options),
      listByTemplateId: async (templateId, options) =>
        filterActive(
          await this.db.collections
            .where("templateId")
            .equals(templateId)
            .toArray(),
          options
        ),
      create: async (entity) => {
        const parsed = parseCollection(entity);
        await this.db.collections.add(parsed);
        return parsed;
      },
      update: async (entity) => {
        const parsed = parseCollection(entity);
        const existing = await this.db.collections.get(parsed.id);
        if (!existing) {
          throw new Error(`Collection not found: ${parsed.id}`);
        }
        await this.db.collections.put(parsed);
        return parsed;
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.collections.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.collections.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      }
    };

    this.places = {
      getById: async (id, options) =>
        maybeFilterSingle(await this.db.places.get(id), options),
      list: async (options) =>
        filterActive(await this.db.places.toArray(), options),
      listByCountry: async (countryCode, options) =>
        filterActive(
          await this.db.places
            .where("countryCode")
            .equals(countryCode)
            .toArray(),
          options
        ),
      create: async (entity) => {
        const parsed = parsePlace(entity);
        await this.db.places.add(parsed);
        return parsed;
      },
      update: async (entity) => {
        const parsed = parsePlace(entity);
        const existing = await this.db.places.get(parsed.id);
        if (!existing) {
          throw new Error(`Place not found: ${parsed.id}`);
        }
        await this.db.places.put(parsed);
        return parsed;
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.places.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.places.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      }
    };

    this.entries = {
      getById: async (id, options) => {
        const row = await this.db.collectionEntries.get(id);
        const filtered = maybeFilterSingle(row, options);
        return filtered ? fromDexieCollectionEntry(filtered) : undefined;
      },
      list: async (options) =>
        filterActive(await this.db.collectionEntries.toArray(), options).map(
          fromDexieCollectionEntry
        ),
      listByCollection: async (collectionId, options) =>
        filterActive(
          await this.db.collectionEntries
            .where("collectionId")
            .equals(collectionId)
            .toArray(),
          options
        )
          .map(fromDexieCollectionEntry)
          .sort((a, b) => a.sortOrder - b.sortOrder),
      listByPlace: async (placeId, options) =>
        filterActive(
          await this.db.collectionEntries
            .where("placeId")
            .equals(placeId)
            .toArray(),
          options
        ).map(fromDexieCollectionEntry),
      listByTemplateEntryId: async (templateEntryId, options) =>
        filterActive(
          await this.db.collectionEntries
            .where("templateEntryId")
            .equals(templateEntryId)
            .toArray(),
          options
        ).map(fromDexieCollectionEntry),
      create: async (entity) => {
        const row = toDexieCollectionEntry(entity);
        const parentCollection = await this.db.collections.get(row.collectionId);
        if (!parentCollection) {
          throw new Error(
            `Foreign key violation: collection not found (${row.collectionId})`
          );
        }
        if (row.placeId) {
          const place = await this.db.places.get(row.placeId);
          if (!place) {
            throw new Error(
              `Foreign key violation: place not found (${row.placeId})`
            );
          }
        }
        await this.db.collectionEntries.add(row);
        return fromDexieCollectionEntry(row);
      },
      update: async (entity) => {
        const row = toDexieCollectionEntry(entity);
        const existing = await this.db.collectionEntries.get(row.id);
        if (!existing) {
          throw new Error(`CollectionEntry not found: ${row.id}`);
        }
        const parentCollection = await this.db.collections.get(row.collectionId);
        if (!parentCollection) {
          throw new Error(
            `Foreign key violation: collection not found (${row.collectionId})`
          );
        }
        if (row.placeId) {
          const place = await this.db.places.get(row.placeId);
          if (!place) {
            throw new Error(
              `Foreign key violation: place not found (${row.placeId})`
            );
          }
        }
        await this.db.collectionEntries.put(row);
        return fromDexieCollectionEntry(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.collectionEntries.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.collectionEntries.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      }
    };

    this.visits = {
      getById: async (id, options) =>
        maybeFilterSingle(await this.db.visits.get(id), options),
      list: async (options) =>
        filterActive(await this.db.visits.toArray(), options),
      listByEntry: async (entryId, options) =>
        sortVisitsByVisitedAtAsc(
          filterActive(
            await this.db.visits.where("entryId").equals(entryId).toArray(),
            options
          )
        ),
      listActiveByEntry: async (entryId) =>
        sortVisitsByVisitedAtAsc(
          filterActive(
            await this.db.visits.where("entryId").equals(entryId).toArray(),
            { includeDeleted: false }
          )
        ),
      isEntryVisited: async (entryId) => {
        const visits = await this.db.visits
          .where("entryId")
          .equals(entryId)
          .toArray();
        return visits.some((visit) => !visit.deletedAt);
      },
      create: async (entity) => {
        const parsed = parseVisit(entity);
        const entry = await this.db.collectionEntries.get(parsed.entryId);
        if (!entry) {
          throw new Error(
            `Foreign key violation: entry not found (${parsed.entryId})`
          );
        }
        await this.db.visits.add(parsed);
        return parsed;
      },
      update: async (entity) => {
        const parsed = parseVisit(entity);
        const existing = await this.db.visits.get(parsed.id);
        if (!existing) {
          throw new Error(`Visit not found: ${parsed.id}`);
        }
        const entry = await this.db.collectionEntries.get(parsed.entryId);
        if (!entry) {
          throw new Error(
            `Foreign key violation: entry not found (${parsed.entryId})`
          );
        }
        await this.db.visits.put(parsed);
        return parsed;
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.visits.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.visits.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      }
    };

    const countMediaRefsInternal = async (
      mediaId: UUID
    ): Promise<MediaRefCounts> => {
      const [entryLinks, visitLinks, collections] = await Promise.all([
        this.db.entryMedia.where("mediaId").equals(mediaId).toArray(),
        this.db.visitMedia.where("mediaId").equals(mediaId).toArray(),
        this.db.collections.toArray()
      ]);

      const entryMedia = entryLinks.filter((l) => !l.deletedAt).length;
      const visitMedia = visitLinks.filter((l) => !l.deletedAt).length;
      const collectionCovers = collections.filter(
        (c) => !c.deletedAt && c.coverMediaId === mediaId
      ).length;

      return {
        total: entryMedia + visitMedia + collectionCovers,
        entryMedia,
        visitMedia,
        collectionCovers
      };
    };

    this.media = {
      getById: async (id, options) => {
        const row = await this.db.media.get(id);
        const filtered = maybeFilterSingle(row, options);
        return filtered ? fromDexieMedia(filtered) : undefined;
      },
      list: async (options) =>
        filterActive(await this.db.media.toArray(), options).map(fromDexieMedia),
      getByStorageKey: async (storageKey, options) => {
        const row = await this.db.media
          .where("storageKey")
          .equals(storageKey)
          .first();
        const filtered = maybeFilterSingle(row, options);
        return filtered ? fromDexieMedia(filtered) : undefined;
      },
      listBySha256: async (sha256, options) =>
        filterActive(
          await this.db.media.where("sha256").equals(sha256).toArray(),
          options
        ).map(fromDexieMedia),
      create: async (entity) => {
        const row = toDexieMedia(entity);
        const existingByKey = await this.db.media
          .where("storageKey")
          .equals(row.storageKey)
          .first();
        if (existingByKey) {
          throw new Error(
            `Unique constraint violation: media storageKey '${row.storageKey}' already exists`
          );
        }
        await this.db.media.add(row);
        return fromDexieMedia(row);
      },
      update: async (entity) => {
        const row = toDexieMedia(entity);
        const existing = await this.db.media.get(row.id);
        if (!existing) {
          throw new Error(`Media not found: ${row.id}`);
        }
        const conflict = await this.db.media
          .where("storageKey")
          .equals(row.storageKey)
          .first();
        if (conflict && conflict.id !== row.id) {
          throw new Error(
            `Unique constraint violation: media storageKey '${row.storageKey}' already exists`
          );
        }
        await this.db.media.put(row);
        return fromDexieMedia(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.media.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.media.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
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
        const row = await this.db.entryMedia.get(id);
        const filtered = maybeFilterSingle(row, options);
        return filtered ? fromDexieEntryMedia(filtered) : undefined;
      },
      list: async (options) =>
        filterActive(await this.db.entryMedia.toArray(), options).map(
          fromDexieEntryMedia
        ),
      listByEntry: async (entryId, options) =>
        filterActive(
          await this.db.entryMedia.where("entryId").equals(entryId).toArray(),
          options
        )
          .map(fromDexieEntryMedia)
          .sort((a, b) => a.sortOrder - b.sortOrder),
      listByMedia: async (mediaId, options) =>
        filterActive(
          await this.db.entryMedia.where("mediaId").equals(mediaId).toArray(),
          options
        ).map(fromDexieEntryMedia),
      link: async (entryMedia) => {
        const row = toDexieEntryMedia(entryMedia);
        const [entry, media] = await Promise.all([
          this.db.collectionEntries.get(row.entryId),
          this.db.media.get(row.mediaId)
        ]);
        if (!entry) {
          throw new Error(
            `Foreign key violation: entry not found (${row.entryId})`
          );
        }
        if (!media) {
          throw new Error(
            `Foreign key violation: media not found (${row.mediaId})`
          );
        }
        if (!row.deletedAt && media.deletedAt) {
          throw new Error(
            `Cannot link active entryMedia to soft-deleted media (${row.mediaId})`
          );
        }
        await this.db.entryMedia.add(row);
        return fromDexieEntryMedia(row);
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.entryMedia.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.entryMedia.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      },
      softDeleteByEntry: async (entryId, deletedAt = new Date().toISOString()) => {
        const links = await this.db.entryMedia
          .where("entryId")
          .equals(entryId)
          .toArray();
        const active = links.filter((l) => !l.deletedAt);
        if (active.length === 0) {
          return 0;
        }
        await this.db.entryMedia.bulkPut(
          active.map((l) => ({ ...l, deletedAt, updatedAt: deletedAt }))
        );
        return active.length;
      },
      countRefs: async (mediaId) => {
        const refs = await countMediaRefsInternal(mediaId);
        return refs.total;
      }
    };

    this.visitMedia = {
      getById: async (id, options) =>
        maybeFilterSingle(await this.db.visitMedia.get(id), options),
      list: async (options) =>
        filterActive(await this.db.visitMedia.toArray(), options),
      listByVisit: async (visitId, options) =>
        filterActive(
          await this.db.visitMedia.where("visitId").equals(visitId).toArray(),
          options
        ).sort((a, b) => a.sortOrder - b.sortOrder),
      listByMedia: async (mediaId, options) =>
        filterActive(
          await this.db.visitMedia.where("mediaId").equals(mediaId).toArray(),
          options
        ),
      link: async (visitMedia) => {
        const parsed = parseVisitMedia(visitMedia);
        const [visit, media] = await Promise.all([
          this.db.visits.get(parsed.visitId),
          this.db.media.get(parsed.mediaId)
        ]);
        if (!visit) {
          throw new Error(
            `Foreign key violation: visit not found (${parsed.visitId})`
          );
        }
        if (!media) {
          throw new Error(
            `Foreign key violation: media not found (${parsed.mediaId})`
          );
        }
        if (!parsed.deletedAt && media.deletedAt) {
          throw new Error(
            `Cannot link active visitMedia to soft-deleted media (${parsed.mediaId})`
          );
        }
        await this.db.visitMedia.add(parsed);
        return parsed;
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.visitMedia.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.visitMedia.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      },
      softDeleteByVisit: async (visitId, deletedAt = new Date().toISOString()) => {
        const links = await this.db.visitMedia
          .where("visitId")
          .equals(visitId)
          .toArray();
        const active = links.filter((l) => !l.deletedAt);
        if (active.length === 0) {
          return 0;
        }
        await this.db.visitMedia.bulkPut(
          active.map((l) => ({ ...l, deletedAt, updatedAt: deletedAt }))
        );
        return active.length;
      }
    };

    this.categories = {
      getById: async (id, options) =>
        maybeFilterSingle(await this.db.categories.get(id), options),
      list: async (options) =>
        filterActive(await this.db.categories.toArray(), options),
      create: async (entity) => {
        const parsed = parseCategory(entity);
        if (parsed.parentId) {
          const parent = await this.db.categories.get(parsed.parentId);
          if (!parent) {
            throw new Error(
              `Foreign key violation: parent category not found (${parsed.parentId})`
            );
          }
        }
        await this.db.categories.add(parsed);
        return parsed;
      },
      update: async (entity) => {
        const parsed = parseCategory(entity);
        const existing = await this.db.categories.get(parsed.id);
        if (!existing) {
          throw new Error(`Category not found: ${parsed.id}`);
        }
        await this.db.categories.put(parsed);
        return parsed;
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.categories.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.categories.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      }
    };

    this.tags = {
      getById: async (id, options) =>
        maybeFilterSingle(await this.db.tags.get(id), options),
      list: async (options) =>
        filterActive(await this.db.tags.toArray(), options),
      create: async (entity) => {
        const parsed = parseTag(entity);
        await this.db.tags.add(parsed);
        return parsed;
      },
      update: async (entity) => {
        const parsed = parseTag(entity);
        const existing = await this.db.tags.get(parsed.id);
        if (!existing) {
          throw new Error(`Tag not found: ${parsed.id}`);
        }
        await this.db.tags.put(parsed);
        return parsed;
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.tags.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.tags.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      }
    };

    this.entryTags = {
      list: async (options) =>
        filterActive(await this.db.entryTags.toArray(), options),
      listByEntry: async (entryId, options) =>
        filterActive(
          await this.db.entryTags.where("entryId").equals(entryId).toArray(),
          options
        ),
      link: async (entryTag) => {
        const parsed = parseEntryTag(entryTag);
        const [entry, tag] = await Promise.all([
          this.db.collectionEntries.get(parsed.entryId),
          this.db.tags.get(parsed.tagId)
        ]);
        if (!entry) {
          throw new Error(
            `Foreign key violation: entry not found (${parsed.entryId})`
          );
        }
        if (!tag) {
          throw new Error(
            `Foreign key violation: tag not found (${parsed.tagId})`
          );
        }
        const existing = await this.db.entryTags
          .where("[entryId+tagId]")
          .equals([parsed.entryId, parsed.tagId])
          .first();
        if (existing && !existing.deletedAt && existing.id !== parsed.id) {
          throw new Error(
            `Unique constraint violation: entry ${parsed.entryId} already linked to tag ${parsed.tagId}`
          );
        }
        await this.db.entryTags.put(parsed);
        return parsed;
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.entryTags.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.entryTags.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      },
      softDeleteByEntry: async (entryId, deletedAt = new Date().toISOString()) => {
        const links = await this.db.entryTags
          .where("entryId")
          .equals(entryId)
          .toArray();
        const active = links.filter((l) => !l.deletedAt);
        if (active.length === 0) {
          return 0;
        }
        await this.db.entryTags.bulkPut(
          active.map((l) => ({ ...l, deletedAt, updatedAt: deletedAt }))
        );
        return active.length;
      }
    };

    this.customFields = {
      getById: async (id, options) =>
        maybeFilterSingle(await this.db.customFields.get(id), options),
      list: async (options) =>
        filterActive(await this.db.customFields.toArray(), options),
      listByCollection: async (collectionId, options) =>
        filterActive(
          await this.db.customFields
            .where("collectionId")
            .equals(collectionId)
            .toArray(),
          options
        ).sort((a, b) => a.sortOrder - b.sortOrder),
      create: async (entity) => {
        const parsed = parseCustomField(entity);
        const collection = await this.db.collections.get(parsed.collectionId);
        if (!collection) {
          throw new Error(
            `Foreign key violation: collection not found (${parsed.collectionId})`
          );
        }
        await this.db.customFields.add(parsed);
        return parsed;
      },
      update: async (entity) => {
        const parsed = parseCustomField(entity);
        const existing = await this.db.customFields.get(parsed.id);
        if (!existing) {
          throw new Error(`CustomField not found: ${parsed.id}`);
        }
        await this.db.customFields.put(parsed);
        return parsed;
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.customFields.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.customFields.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      }
    };

    this.fieldValues = {
      list: async (options) =>
        filterActive(await this.db.fieldValues.toArray(), options),
      listByEntry: async (entryId, options) =>
        filterActive(
          await this.db.fieldValues.where("entryId").equals(entryId).toArray(),
          options
        ),
      upsert: async (fieldValue) => {
        const parsed = parseFieldValue(fieldValue);
        const [entry, field] = await Promise.all([
          this.db.collectionEntries.get(parsed.entryId),
          this.db.customFields.get(parsed.fieldId)
        ]);
        if (!entry) {
          throw new Error(
            `Foreign key violation: entry not found (${parsed.entryId})`
          );
        }
        if (!field) {
          throw new Error(
            `Foreign key violation: customField not found (${parsed.fieldId})`
          );
        }
        const existing = await this.db.fieldValues
          .where("[entryId+fieldId]")
          .equals([parsed.entryId, parsed.fieldId])
          .first();
        if (existing && existing.id !== parsed.id) {
          const merged: FieldValue = {
            ...parsed,
            id: existing.id,
            createdAt: existing.createdAt
          };
          await this.db.fieldValues.put(merged);
          return merged;
        }
        await this.db.fieldValues.put(parsed);
        return parsed;
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.fieldValues.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.fieldValues.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      },
      softDeleteByEntry: async (entryId, deletedAt = new Date().toISOString()) => {
        const rows = await this.db.fieldValues
          .where("entryId")
          .equals(entryId)
          .toArray();
        const active = rows.filter((r) => !r.deletedAt);
        if (active.length === 0) {
          return 0;
        }
        await this.db.fieldValues.bulkPut(
          active.map((r) => ({ ...r, deletedAt, updatedAt: deletedAt }))
        );
        return active.length;
      }
    };

    this.translations = {
      list: async (options) =>
        filterActive(await this.db.translations.toArray(), options),
      listByOwner: async (
        ownerType: TranslationOwnerType,
        ownerId: string,
        options?: ListOptions
      ) => {
        const all = await this.db.translations.toArray();
        return filterActive(
          all.filter(
            (t) => t.ownerType === ownerType && t.ownerId === ownerId
          ),
          options
        );
      },
      upsert: async (translation) => {
        const parsed = parseTranslation(translation);
        const existing = await this.db.translations
          .where("[ownerType+ownerId+field+locale]")
          .equals([
            parsed.ownerType,
            parsed.ownerId,
            parsed.field,
            parsed.locale
          ])
          .first();
        if (existing && existing.id !== parsed.id) {
          const merged: Translation = {
            ...parsed,
            id: existing.id,
            createdAt: existing.createdAt
          };
          await this.db.translations.put(merged);
          return merged;
        }
        await this.db.translations.put(parsed);
        return parsed;
      },
      softDelete: async (id, deletedAt = new Date().toISOString()) => {
        const existing = await this.db.translations.get(id);
        if (!existing || existing.deletedAt) {
          return false;
        }
        await this.db.translations.put({
          ...existing,
          deletedAt,
          updatedAt: deletedAt
        });
        return true;
      }
    };

    this.catalogTemplates = {
      list: async (options) =>
        filterActive(await this.db.catalogTemplates.toArray(), options),
      getByTemplateVersion: async (templateId, templateVersion, options) => {
        const row = await this.db.catalogTemplates
          .where("[templateId+templateVersion]")
          .equals([templateId, templateVersion])
          .first();
        return maybeFilterSingle(row, options);
      },
      upsert: async (template) => {
        const parsed = parseCatalogTemplate(template);
        const existing = await this.db.catalogTemplates
          .where("[templateId+templateVersion]")
          .equals([parsed.templateId, parsed.templateVersion])
          .first();
        if (existing && existing.id !== parsed.id) {
          await this.db.catalogTemplates.delete(existing.id);
        }
        await this.db.catalogTemplates.put(parsed);
        return parsed;
      },
      listEntries: async (templateId, templateVersion, options) => {
        const rows = await this.db.catalogTemplateEntries
          .where("[templateId+templateVersion+templateEntryId]")
          .between(
            [templateId, templateVersion, ""],
            [templateId, templateVersion, "\uffff"]
          )
          .toArray();
        return filterActive(rows, options).sort(
          (a, b) => a.sortOrder - b.sortOrder
        );
      },
      upsertEntries: async (entries) => {
        const parsed = entries.map(parseCatalogTemplateEntry);
        await this.db.catalogTemplateEntries.bulkPut(parsed);
      }
    };

    this.backupHistory = {
      list: async (options) =>
        filterActive(await this.db.backupHistory.toArray(), options).sort(
          (a, b) => b.createdAt.localeCompare(a.createdAt)
        ),
      create: async (record) => {
        const parsed = parseBackupHistory(record);
        await this.db.backupHistory.add(parsed);
        return parsed;
      }
    };

    this.settings = {
      get: async () => {
        const existing = await this.db.appSettings.get(APP_SETTINGS_ID);
        if (existing) {
          return existing;
        }
        await this.initialize();
        const initialized = await this.db.appSettings.get(APP_SETTINGS_ID);
        if (!initialized) {
          throw new Error("Failed to initialize singleton appSettings");
        }
        return initialized;
      },
      update: async (patch, updatedAt = new Date().toISOString()) => {
        const current = await this.settings.get();
        const next = parseAppSettings({
          ...current,
          ...patch,
          id: APP_SETTINGS_ID,
          createdAt: current.createdAt,
          updatedAt
        });
        await this.db.appSettings.put(next);
        return next;
      }
    };
  }

  async runMigrations(
    now: ISODateTime = new Date().toISOString()
  ): Promise<MigrationRunResult> {
    return this.runTransaction(async () =>
      runSchemaMigrations(
        {
          listAppliedMigrations: () => this.db.schemaMigrations.toArray(),
          recordMigration: async (record) => {
            await this.db.schemaMigrations.put(record);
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
          listAppliedMigrations: () => this.db.schemaMigrations.toArray(),
          recordMigration: async (record) => {
            await this.db.schemaMigrations.put(record);
          }
        },
        { now }
      );

      const settings = await this.db.appSettings.get(APP_SETTINGS_ID);
      if (!settings) {
        await this.db.appSettings.put(createDefaultAppSettings(now));
      }
    });
  }

  async getSchemaVersion(): Promise<number> {
    const migrations = await this.db.schemaMigrations.toArray();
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
    return this.db.transaction("rw", this.db.tables, fn);
  }

  async exportSnapshot(options: ListOptions = {}): Promise<DatabaseSnapshot> {
    await this.initialize();
    const [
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
    ] = await Promise.all([
      this.db.appSettings.toArray(),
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
      filterActive(await this.db.catalogTemplateEntries.toArray(), options),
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

    const parsedSettings = snapshot.appSettings.map(parseAppSettings);
    const parsedCollections = snapshot.collections.map(parseCollection);
    const parsedPlaces = snapshot.places.map(parsePlace);
    const parsedEntries = snapshot.collectionEntries.map(toDexieCollectionEntry);
    const parsedVisits = snapshot.visits.map(parseVisit);
    const parsedMedia = snapshot.media.map(toDexieMedia);
    const parsedEntryMedia = snapshot.entryMedia.map(toDexieEntryMedia);
    const parsedVisitMedia = snapshot.visitMedia.map(parseVisitMedia);
    const parsedCategories = snapshot.categories.map(parseCategory);
    const parsedTags = snapshot.tags.map(parseTag);
    const parsedEntryTags = snapshot.entryTags.map(parseEntryTag);
    const parsedCustomFields = snapshot.customFields.map(parseCustomField);
    const parsedFieldValues = snapshot.fieldValues.map(parseFieldValue);
    const parsedTranslations = snapshot.translations.map(parseTranslation);
    const parsedTemplates = snapshot.catalogTemplates.map(parseCatalogTemplate);
    const parsedTemplateEntries = snapshot.catalogTemplateEntries.map(
      parseCatalogTemplateEntry
    );
    const parsedBackupHistory = snapshot.backupHistory.map(parseBackupHistory);

    await this.runTransaction(async () => {
      const migration = await this.db.schemaMigrations.get(SCHEMA_VERSION);
      if (!migration) {
        await this.db.schemaMigrations.put({
          version: SCHEMA_VERSION,
          appliedAt: new Date().toISOString()
        });
      }

      await Promise.all([
        this.db.appSettings.clear(),
        this.db.collections.clear(),
        this.db.places.clear(),
        this.db.collectionEntries.clear(),
        this.db.visits.clear(),
        this.db.media.clear(),
        this.db.entryMedia.clear(),
        this.db.visitMedia.clear(),
        this.db.categories.clear(),
        this.db.tags.clear(),
        this.db.entryTags.clear(),
        this.db.customFields.clear(),
        this.db.fieldValues.clear(),
        this.db.translations.clear(),
        this.db.catalogTemplates.clear(),
        this.db.catalogTemplateEntries.clear(),
        this.db.backupHistory.clear()
      ]);

      await Promise.all([
        this.db.appSettings.bulkPut(parsedSettings),
        this.db.collections.bulkPut(parsedCollections),
        this.db.places.bulkPut(parsedPlaces),
        this.db.collectionEntries.bulkPut(parsedEntries),
        this.db.visits.bulkPut(parsedVisits),
        this.db.media.bulkPut(parsedMedia),
        this.db.entryMedia.bulkPut(parsedEntryMedia),
        this.db.visitMedia.bulkPut(parsedVisitMedia),
        this.db.categories.bulkPut(parsedCategories),
        this.db.tags.bulkPut(parsedTags),
        this.db.entryTags.bulkPut(parsedEntryTags),
        this.db.customFields.bulkPut(parsedCustomFields),
        this.db.fieldValues.bulkPut(parsedFieldValues),
        this.db.translations.bulkPut(parsedTranslations),
        this.db.catalogTemplates.bulkPut(parsedTemplates),
        this.db.catalogTemplateEntries.bulkPut(parsedTemplateEntries),
        this.db.backupHistory.bulkPut(parsedBackupHistory)
      ]);
    });
  }

  async checkIntegrity(
    options?: IntegrityCheckOptions
  ): Promise<IntegrityReport> {
    const snapshot = await this.exportSnapshot({ includeDeleted: true });
    return validateDatabaseSnapshot(snapshot, options);
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

export function createDexieRepositories(
  options?: CollectboxDexieOptions
): DexieRepositories {
  return new DexieRepositories(options);
}
