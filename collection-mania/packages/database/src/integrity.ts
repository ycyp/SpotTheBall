import {
  APP_SETTINGS_ID,
  entryStatusSchema,
  storageKeySchema,
  type UUID
} from "@collection-mania/core";
import type {
  DatabaseSnapshot,
  IntegrityCheckOptions,
  IntegrityIssue,
  IntegrityReport
} from "./repositories.js";

/**
 * Validates database referential & domain integrity per DATABASE_SCHEMA.md §8
 * and reconciles derived `isVisited` state per Spec v1.2 §4.2 Rule 7 without
 * ever mutating CollectionEntry.status.
 */
export function validateDatabaseSnapshot(
  snapshot: DatabaseSnapshot,
  options: IntegrityCheckOptions = {}
): IntegrityReport {
  const issues: IntegrityIssue[] = [];

  // 1. app_settings must have exactly one singleton row
  if (
    snapshot.appSettings.length !== 1 ||
    snapshot.appSettings[0]?.id !== APP_SETTINGS_ID
  ) {
    issues.push({
      code: "INVALID_APP_SETTINGS_COUNT",
      table: "appSettings",
      message: `Expected exactly 1 appSettings row with id='${APP_SETTINGS_ID}', found ${snapshot.appSettings.length}`
    });
  }

  const collectionIds = new Set(snapshot.collections.map((c) => c.id));
  const placeIds = new Set(snapshot.places.map((p) => p.id));
  const categoryIds = new Set(snapshot.categories.map((c) => c.id));
  const tagIds = new Set(snapshot.tags.map((t) => t.id));
  const entryIds = new Set(snapshot.collectionEntries.map((e) => e.id));
  const visitIds = new Set(snapshot.visits.map((v) => v.id));
  const customFieldIds = new Set(snapshot.customFields.map((f) => f.id));
  const mediaById = new Map(snapshot.media.map((m) => [m.id, m]));

  // 2. Check Media storageKey validity, uniqueness, and optional blob presence
  const seenStorageKeys = new Set<string>();
  for (const media of snapshot.media) {
    if (!storageKeySchema.safeParse(media.storageKey).success) {
      issues.push({
        code: "INVALID_STORAGE_KEY",
        table: "media",
        recordId: media.id,
        message: `Media ${media.id} has invalid storageKey '${media.storageKey}'`
      });
    }

    if (seenStorageKeys.has(media.storageKey)) {
      issues.push({
        code: "DUPLICATE_STORAGE_KEY",
        table: "media",
        recordId: media.id,
        message: `Duplicate media storageKey '${media.storageKey}'`
      });
    } else {
      seenStorageKeys.add(media.storageKey);
    }

    if (
      options.availableStorageKeys &&
      !media.deletedAt &&
      !options.availableStorageKeys.has(media.storageKey)
    ) {
      issues.push({
        code: "MISSING_MEDIA_BLOB",
        table: "media",
        recordId: media.id,
        message: `Active media ${media.id} missing blob for storageKey '${media.storageKey}'`
      });
    }
  }

  // 3. Categories FK
  for (const category of snapshot.categories) {
    if (category.parentId && !categoryIds.has(category.parentId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "categories",
        recordId: category.id,
        message: `Category ${category.id} references missing parentId ${category.parentId}`
      });
    }
  }

  // 4. Collections FK & active coverMedia check
  for (const collection of snapshot.collections) {
    if (collection.categoryId && !categoryIds.has(collection.categoryId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "collections",
        recordId: collection.id,
        message: `Collection ${collection.id} references missing categoryId ${collection.categoryId}`
      });
    }
    if (collection.coverMediaId) {
      const cover = mediaById.get(collection.coverMediaId);
      if (!cover) {
        issues.push({
          code: "MISSING_FOREIGN_KEY",
          table: "collections",
          recordId: collection.id,
          message: `Collection ${collection.id} references missing coverMediaId ${collection.coverMediaId}`
        });
      } else if (!collection.deletedAt && cover.deletedAt) {
        issues.push({
          code: "ACTIVE_LINK_TO_DELETED_MEDIA",
          table: "collections",
          recordId: collection.id,
          message: `Active collection ${collection.id} cover references soft-deleted media ${cover.id}`
        });
      }
    }
  }

  // 5. CollectionEntries FK & strict EntryStatus check (forbids "visited")
  for (const entry of snapshot.collectionEntries) {
    if (!entryStatusSchema.safeParse(entry.status).success) {
      issues.push({
        code: "INVALID_ENTRY_STATUS",
        table: "collectionEntries",
        recordId: entry.id,
        message: `Entry ${entry.id} has invalid persisted status '${String(entry.status)}'`
      });
    }
    if (!collectionIds.has(entry.collectionId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "collectionEntries",
        recordId: entry.id,
        message: `Entry ${entry.id} references missing collectionId ${entry.collectionId}`
      });
    }
    if (entry.placeId && !placeIds.has(entry.placeId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "collectionEntries",
        recordId: entry.id,
        message: `Entry ${entry.id} references missing placeId ${entry.placeId}`
      });
    }
  }

  // 6. Visits FK & derived isVisited calculation
  const activeVisitCounts = new Map<UUID, number>();
  for (const visit of snapshot.visits) {
    if (!entryIds.has(visit.entryId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "visits",
        recordId: visit.id,
        message: `Visit ${visit.id} references missing entryId ${visit.entryId}`
      });
    }
    if (!visit.deletedAt) {
      activeVisitCounts.set(
        visit.entryId,
        (activeVisitCounts.get(visit.entryId) ?? 0) + 1
      );
    }
  }

  // 7. EntryMedia FK & active link to deleted media check
  for (const link of snapshot.entryMedia) {
    if (!entryIds.has(link.entryId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "entryMedia",
        recordId: link.id,
        message: `EntryMedia ${link.id} references missing entryId ${link.entryId}`
      });
    }
    const media = mediaById.get(link.mediaId);
    if (!media) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "entryMedia",
        recordId: link.id,
        message: `EntryMedia ${link.id} references missing mediaId ${link.mediaId}`
      });
    } else if (!link.deletedAt && media.deletedAt) {
      issues.push({
        code: "ACTIVE_LINK_TO_DELETED_MEDIA",
        table: "entryMedia",
        recordId: link.id,
        message: `Active EntryMedia ${link.id} references soft-deleted media ${media.id}`
      });
    }
  }

  // 8. VisitMedia FK & active link to deleted media check
  for (const link of snapshot.visitMedia) {
    if (!visitIds.has(link.visitId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "visitMedia",
        recordId: link.id,
        message: `VisitMedia ${link.id} references missing visitId ${link.visitId}`
      });
    }
    const media = mediaById.get(link.mediaId);
    if (!media) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "visitMedia",
        recordId: link.id,
        message: `VisitMedia ${link.id} references missing mediaId ${link.mediaId}`
      });
    } else if (!link.deletedAt && media.deletedAt) {
      issues.push({
        code: "ACTIVE_LINK_TO_DELETED_MEDIA",
        table: "visitMedia",
        recordId: link.id,
        message: `Active VisitMedia ${link.id} references soft-deleted media ${media.id}`
      });
    }
  }

  // 9. EntryTags, CustomFields, FieldValues FK
  for (const link of snapshot.entryTags) {
    if (!entryIds.has(link.entryId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "entryTags",
        recordId: link.id,
        message: `EntryTag ${link.id} references missing entryId ${link.entryId}`
      });
    }
    if (!tagIds.has(link.tagId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "entryTags",
        recordId: link.id,
        message: `EntryTag ${link.id} references missing tagId ${link.tagId}`
      });
    }
  }

  for (const field of snapshot.customFields) {
    if (!collectionIds.has(field.collectionId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "customFields",
        recordId: field.id,
        message: `CustomField ${field.id} references missing collectionId ${field.collectionId}`
      });
    }
  }

  for (const fv of snapshot.fieldValues) {
    if (!entryIds.has(fv.entryId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "fieldValues",
        recordId: fv.id,
        message: `FieldValue ${fv.id} references missing entryId ${fv.entryId}`
      });
    }
    if (!customFieldIds.has(fv.fieldId)) {
      issues.push({
        code: "MISSING_FOREIGN_KEY",
        table: "fieldValues",
        recordId: fv.id,
        message: `FieldValue ${fv.id} references missing fieldId ${fv.fieldId}`
      });
    }
  }

  const derivedVisitedByEntryId: Record<UUID, boolean> = {};
  for (const entry of snapshot.collectionEntries) {
    derivedVisitedByEntryId[entry.id] =
      (activeVisitCounts.get(entry.id) ?? 0) > 0;
  }

  return {
    ok: issues.length === 0,
    issues,
    derivedVisitedByEntryId
  };
}
