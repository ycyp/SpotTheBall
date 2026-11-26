import {
  DEFAULT_COMPLETION_STATUSES,
  createId,
  type CatalogTemplate,
  type CatalogTemplateEntry,
  type Collection,
  type CollectionEntry,
  type CompletionKey,
  type ISODateTime,
  type Place,
  type UUID
} from "@collection-mania/core";
import type { Repositories } from "@collection-mania/database";
import { catalogFileSchema, type CatalogEntryInput, type CatalogFile } from "./schema.js";

export interface ImportCatalogOptions {
  collectionName?: string;
  completionStatuses?: CompletionKey[];
  now?: ISODateTime;
}

export interface ImportCatalogResult {
  template: CatalogTemplate;
  collection: Collection;
  entriesCount: number;
  placesCount: number;
  isLicenseCleared: boolean;
}

export interface ApplyTemplateUpdateResult {
  updatedEntryIds: UUID[];
  skippedUserModifiedEntryIds: UUID[];
  newTemplateEntries: CatalogEntryInput[];
  removedFromTemplateEntryIds: UUID[];
}

/**
 * Imports a versioned catalog template into the user's independent Collection copy
 * inside a single DB transaction (Spec v1.2 §7, ARCHITECTURE.md §10).
 *
 * - Persists provenance/license metadata in `catalog_templates` & `catalog_template_entries`.
 * - Sets `templateId`, `templateVersion`, `templateEntryId` on every entry.
 * - Writes `suggestedCheckinRadiusMeters` onto `CollectionEntry`, NEVER onto `Place`.
 * - Writes localized names into `translations` table, never concatenating into one name field.
 */
export async function importCatalogTemplate(
  repos: Repositories,
  rawCatalog: unknown,
  options: ImportCatalogOptions = {}
): Promise<ImportCatalogResult> {
  const catalog: CatalogFile = catalogFileSchema.parse(rawCatalog);
  const now = options.now ?? new Date().toISOString();

  return repos.runTransaction(async () => {
    const template: CatalogTemplate = {
      id: `${catalog.templateId}@${catalog.templateVersion}`,
      templateId: catalog.templateId,
      templateVersion: catalog.templateVersion,
      title: catalog.title,
      sourceName: catalog.sourceName,
      license: catalog.license,
      attribution: catalog.attribution,
      retrievedAt: catalog.retrievedAt,
      createdAt: now,
      updatedAt: now,
      ...(catalog.sourceUrl !== undefined
        ? { sourceUrl: catalog.sourceUrl }
        : {})
    };
    await repos.catalogTemplates.upsert(template);

    const templateEntries: CatalogTemplateEntry[] = catalog.entries.map(
      (item, index) => ({
        id: `${catalog.templateId}@${catalog.templateVersion}#${item.templateEntryId}`,
        templateId: catalog.templateId,
        templateVersion: catalog.templateVersion,
        templateEntryId: item.templateEntryId,
        title: item.title,
        sortOrder: index,
        createdAt: now,
        updatedAt: now,
        ...(item.description !== undefined
          ? { description: item.description }
          : {}),
        ...(item.countryCode !== undefined
          ? { countryCode: item.countryCode }
          : {}),
        ...(item.latitude !== undefined ? { latitude: item.latitude } : {}),
        ...(item.longitude !== undefined ? { longitude: item.longitude } : {}),
        ...(item.address !== undefined ? { address: item.address } : {}),
        ...(item.suggestedCheckinRadiusMeters !== undefined
          ? { suggestedCheckinRadiusMeters: item.suggestedCheckinRadiusMeters }
          : {}),
        ...(item.officialUrl !== undefined
          ? { officialUrl: item.officialUrl }
          : {}),
        ...(item.sourceName !== undefined
          ? { sourceName: item.sourceName }
          : {}),
        ...(item.sourceUrl !== undefined ? { sourceUrl: item.sourceUrl } : {}),
        ...(item.license !== undefined ? { license: item.license } : {}),
        ...(item.attribution !== undefined
          ? { attribution: item.attribution }
          : {}),
        ...(item.retrievedAt !== undefined
          ? { retrievedAt: item.retrievedAt }
          : {})
      })
    );
    await repos.catalogTemplates.upsertEntries(templateEntries);

    const collection = await repos.collections.create({
      id: createId(),
      name: options.collectionName ?? catalog.title,
      collectionType: "curated",
      templateId: catalog.templateId,
      templateVersion: catalog.templateVersion,
      completionStatuses: options.completionStatuses ?? [
        ...DEFAULT_COMPLETION_STATUSES
      ],
      visibility: "private",
      createdAt: now,
      updatedAt: now,
      ...(catalog.description !== undefined
        ? { description: catalog.description }
        : {})
    });

    let placesCount = 0;

    for (let index = 0; index < catalog.entries.length; index += 1) {
      const item = catalog.entries[index]!;
      let placeId: UUID | undefined;

      const hasPlaceData =
        item.latitude !== undefined ||
        item.longitude !== undefined ||
        item.countryCode !== undefined ||
        item.address !== undefined;

      if (hasPlaceData) {
        const place: Place = await repos.places.create({
          id: createId(),
          name: item.title,
          createdAt: now,
          updatedAt: now,
          ...(item.countryCode !== undefined
            ? { countryCode: item.countryCode }
            : {}),
          ...(item.latitude !== undefined ? { latitude: item.latitude } : {}),
          ...(item.longitude !== undefined
            ? { longitude: item.longitude }
            : {}),
          ...(item.address !== undefined ? { address: item.address } : {})
        });
        placeId = place.id;
        placesCount += 1;
      }

      const entry: CollectionEntry = await repos.entries.create({
        id: createId(),
        collectionId: collection.id,
        title: item.title,
        status: "not_visited",
        sortOrder: index,
        templateId: catalog.templateId,
        templateEntryId: item.templateEntryId,
        templateVersion: catalog.templateVersion,
        isUserModified: false,
        userModifiedFields: [],
        createdAt: now,
        updatedAt: now,
        ...(placeId !== undefined ? { placeId } : {}),
        ...(item.description !== undefined
          ? { description: item.description }
          : {}),
        ...(item.suggestedCheckinRadiusMeters !== undefined
          ? { checkinRadiusMeters: item.suggestedCheckinRadiusMeters }
          : {})
      });

      if (item.translations && item.translations.length > 0) {
        for (const tr of item.translations) {
          await repos.translations.upsert({
            id: createId(),
            ownerType: "entry",
            ownerId: entry.id,
            field: tr.field,
            locale: tr.locale,
            text: tr.text,
            createdAt: now,
            updatedAt: now
          });
        }
      }
    }

    return {
      template,
      collection,
      entriesCount: catalog.entries.length,
      placesCount,
      isLicenseCleared: catalog.isLicenseCleared
    };
  });
}

/**
 * Non-destructive template update (Spec v1.2 §7.1):
 * - NEVER silently overwrites fields listed in `userModifiedFields` or entries marked `isUserModified`
 *   when no field-level list is specified.
 * - NEVER auto-deletes entries removed from a newer template version.
 * - Reports new template items so the user can opt in.
 */
export async function applyCatalogTemplateUpdate(
  repos: Repositories,
  collectionId: UUID,
  rawCatalog: unknown,
  now: ISODateTime = new Date().toISOString()
): Promise<ApplyTemplateUpdateResult> {
  const catalog: CatalogFile = catalogFileSchema.parse(rawCatalog);

  return repos.runTransaction(async () => {
    const collection = await repos.collections.getById(collectionId);
    if (!collection) {
      throw new Error(`Collection not found: ${collectionId}`);
    }

    const existingEntries = await repos.entries.listByCollection(collectionId);
    const byTemplateEntryId = new Map<string, CollectionEntry>();
    for (const entry of existingEntries) {
      if (entry.templateEntryId) {
        byTemplateEntryId.set(entry.templateEntryId, entry);
      }
    }

    const incomingIds = new Set(
      catalog.entries.map((item) => item.templateEntryId)
    );

    const updatedEntryIds: UUID[] = [];
    const skippedUserModifiedEntryIds: UUID[] = [];
    const newTemplateEntries: CatalogEntryInput[] = [];
    const removedFromTemplateEntryIds: UUID[] = [];

    for (const entry of existingEntries) {
      if (entry.templateEntryId && !incomingIds.has(entry.templateEntryId)) {
        // Spec §7.1: NEVER auto-delete user's entry when removed from template
        removedFromTemplateEntryIds.push(entry.id);
      }
    }

    for (const item of catalog.entries) {
      const existing = byTemplateEntryId.get(item.templateEntryId);
      if (!existing) {
        newTemplateEntries.push(item);
        continue;
      }

      const modifiedFields = new Set(existing.userModifiedFields ?? []);
      const wholeEntryProtected =
        Boolean(existing.isUserModified) && modifiedFields.size === 0;

      if (wholeEntryProtected) {
        skippedUserModifiedEntryIds.push(existing.id);
        continue;
      }

      const nextTitle = modifiedFields.has("title")
        ? existing.title
        : item.title;
      const nextDescription = modifiedFields.has("description")
        ? existing.description
        : item.description ?? existing.description;
      const nextRadius = modifiedFields.has("checkinRadiusMeters")
        ? existing.checkinRadiusMeters
        : item.suggestedCheckinRadiusMeters ?? existing.checkinRadiusMeters;

      if (modifiedFields.size > 0) {
        skippedUserModifiedEntryIds.push(existing.id);
      }

      const changed =
        nextTitle !== existing.title ||
        nextDescription !== existing.description ||
        nextRadius !== existing.checkinRadiusMeters ||
        existing.templateVersion !== catalog.templateVersion;

      if (changed) {
        await repos.entries.update({
          ...existing,
          title: nextTitle,
          description: nextDescription,
          checkinRadiusMeters: nextRadius,
          templateVersion: catalog.templateVersion,
          updatedAt: now
        });
        updatedEntryIds.push(existing.id);
      }
    }

    await repos.collections.update({
      ...collection,
      templateVersion: catalog.templateVersion,
      updatedAt: now
    });

    return {
      updatedEntryIds,
      skippedUserModifiedEntryIds,
      newTemplateEntries,
      removedFromTemplateEntryIds
    };
  });
}
