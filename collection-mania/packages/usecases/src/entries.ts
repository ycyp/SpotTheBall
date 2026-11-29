import {
  createId,
  entryStatusSchema,
  projectEntryDisplay,
  resolveRadius,
  type CollectionEntry,
  type EntryMedia,
  type EntryStatus,
  type ISODateTime,
  type UUID
} from "@collection-mania/core";
import type { DeleteMediaResult } from "@collection-mania/media";
import type {
  CreateEntryInput,
  DeleteEntryOptions,
  DeleteEntryResult,
  EntryDetail,
  EntryListFilter,
  EntryListItem,
  EntryMediaItem,
  EntryUseCases,
  MappableEntryFilter,
  MappableEntryItem,
  MappablePlace,
  UpdateEntryPatch,
  UseCasesDeps,
  VisitMediaItem
} from "./types.js";

const TEMPLATE_TRACKED_FIELDS = [
  "title",
  "description",
  "placeId",
  "checkinRadiusMeters",
  "attributes"
] as const;

function selectPreviewMediaId(links: readonly EntryMedia[]): UUID | undefined {
  if (links.length === 0) {
    return undefined;
  }
  const sorted = [...links].sort((a, b) => a.sortOrder - b.sortOrder);
  const cover = sorted.find((link) => link.isCover === true);
  return (cover ?? sorted[0])?.mediaId;
}

export function createEntryUseCases(deps: UseCasesDeps): EntryUseCases {
  const { repos, mediaService } = deps;

  return {
    async createEntry(input: CreateEntryInput): Promise<CollectionEntry> {
      const status = entryStatusSchema.parse(input.status ?? "not_visited");
      const now = input.now ?? new Date().toISOString();

      let sortOrder = input.sortOrder;
      if (sortOrder === undefined) {
        const existing = await repos.entries.listByCollection(
          input.collectionId
        );
        sortOrder = existing.length;
      }

      const entry: CollectionEntry = {
        id: input.id ?? createId(),
        collectionId: input.collectionId,
        title: input.title,
        status,
        sortOrder,
        isUserModified: false,
        userModifiedFields: [],
        createdAt: now,
        updatedAt: now,
        ...(input.placeId !== undefined ? { placeId: input.placeId } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.attributes !== undefined
          ? { attributes: input.attributes }
          : {}),
        ...(input.checkinRadiusMeters !== undefined
          ? { checkinRadiusMeters: input.checkinRadiusMeters }
          : {}),
        ...(input.templateId !== undefined
          ? { templateId: input.templateId }
          : {}),
        ...(input.templateEntryId !== undefined
          ? { templateEntryId: input.templateEntryId }
          : {}),
        ...(input.templateVersion !== undefined
          ? { templateVersion: input.templateVersion }
          : {})
      };

      return repos.entries.create(entry);
    },

    async getEntryDetail(entryId: UUID): Promise<EntryDetail | undefined> {
      const entry = await repos.entries.getById(entryId);
      if (!entry) {
        return undefined;
      }

      const [place, visits, settings, entryMediaLinks] = await Promise.all([
        entry.placeId ? repos.places.getById(entry.placeId) : undefined,
        repos.visits.listActiveByEntry(entry.id),
        repos.settings.get(),
        repos.entryMedia.listByEntry(entry.id)
      ]);

      const mediaItems: EntryMediaItem[] = [];
      for (const link of entryMediaLinks) {
        const media = await repos.media.getById(link.mediaId);
        if (media) {
          mediaItems.push({ link, media });
        }
      }

      const visitMediaByVisitId: Record<UUID, VisitMediaItem[]> = {};
      for (const visit of visits) {
        const links = await repos.visitMedia.listByVisit(visit.id);
        const items: VisitMediaItem[] = [];
        for (const link of links) {
          const media = await repos.media.getById(link.mediaId);
          if (media) {
            items.push({ link, media });
          }
        }
        visitMediaByVisitId[visit.id] = items;
      }

      return {
        entry,
        ...(place !== undefined ? { place } : {}),
        visits,
        display: projectEntryDisplay(entry, visits),
        effectiveCheckinRadiusMeters: resolveRadius(entry, settings),
        media: mediaItems,
        visitMediaByVisitId
      };
    },

    async listEntriesWithDisplay(
      collectionId: UUID,
      filter: EntryListFilter = {}
    ): Promise<EntryListItem[]> {
      const [entries, settings] = await Promise.all([
        repos.entries.listByCollection(collectionId),
        repos.settings.get()
      ]);

      const normalizedSearch = filter.search?.trim().toLowerCase();
      const items: EntryListItem[] = [];

      for (const entry of entries) {
        const visits = await repos.visits.listActiveByEntry(entry.id);
        const display = projectEntryDisplay(entry, visits);

        if (filter.status !== undefined && entry.status !== filter.status) {
          continue;
        }
        if (
          filter.isVisited !== undefined &&
          display.isVisited !== filter.isVisited
        ) {
          continue;
        }
        if (normalizedSearch && normalizedSearch.length > 0) {
          const titleMatch = entry.title
            .toLowerCase()
            .includes(normalizedSearch);
          const descMatch =
            entry.description?.toLowerCase().includes(normalizedSearch) ?? false;
          if (!titleMatch && !descMatch) {
            continue;
          }
        }

        const entryMediaLinks = await repos.entryMedia.listByEntry(entry.id);
        const previewMediaId = selectPreviewMediaId(entryMediaLinks);

        items.push({
          entry,
          display,
          effectiveCheckinRadiusMeters: resolveRadius(entry, settings),
          ...(previewMediaId !== undefined ? { previewMediaId } : {})
        });
      }

      return items;
    },

    /**
     * Spec v1.2 §5.2:
     * Lists active Entries that have an active Place with valid coordinates
     * for either the Global Collection Map (collectionId omitted) or Single Collection Map.
     * Entries without coordinates are never forced onto the map.
     */
    async listMappableEntries(
      filter: MappableEntryFilter = {}
    ): Promise<MappableEntryItem[]> {
      const [collections, places, visits, settings] = await Promise.all([
        repos.collections.list(),
        repos.places.list(),
        repos.visits.list(),
        repos.settings.get()
      ]);

      const collectionById = new Map(collections.map((c) => [c.id, c]));
      const placeById = new Map(places.map((p) => [p.id, p]));

      const targetEntries = filter.collectionId
        ? await repos.entries.listByCollection(filter.collectionId)
        : await repos.entries.list();

      const visitsByEntryId = new Map<UUID, typeof visits>();
      for (const visit of visits) {
        const list = visitsByEntryId.get(visit.entryId);
        if (list) {
          list.push(visit);
        } else {
          visitsByEntryId.set(visit.entryId, [visit]);
        }
      }

      const normalizedSearch = filter.search?.trim().toLowerCase();
      const results: MappableEntryItem[] = [];

      for (const entry of targetEntries) {
        const collection = collectionById.get(entry.collectionId);
        if (!collection) {
          continue;
        }
        if (!entry.placeId) {
          continue;
        }
        const place = placeById.get(entry.placeId);
        if (
          !place ||
          typeof place.latitude !== "number" ||
          typeof place.longitude !== "number" ||
          !Number.isFinite(place.latitude) ||
          !Number.isFinite(place.longitude)
        ) {
          continue;
        }

        const entryVisits = visitsByEntryId.get(entry.id) ?? [];
        const display = projectEntryDisplay(entry, entryVisits);

        if (filter.status !== undefined && entry.status !== filter.status) {
          continue;
        }
        if (
          filter.isVisited !== undefined &&
          display.isVisited !== filter.isVisited
        ) {
          continue;
        }
        if (normalizedSearch && normalizedSearch.length > 0) {
          const titleMatch = entry.title
            .toLowerCase()
            .includes(normalizedSearch);
          const descMatch =
            entry.description?.toLowerCase().includes(normalizedSearch) ?? false;
          const placeMatch = place.name
            .toLowerCase()
            .includes(normalizedSearch);
          if (!titleMatch && !descMatch && !placeMatch) {
            continue;
          }
        }

        results.push({
          entry,
          collection,
          place: place as MappablePlace,
          display,
          effectiveCheckinRadiusMeters: resolveRadius(entry, settings)
        });
      }

      return results;
    },

    async updateEntry(
      entryId: UUID,
      patch: UpdateEntryPatch
    ): Promise<CollectionEntry> {
      const existing = await repos.entries.getById(entryId);
      if (!existing) {
        throw new Error(`CollectionEntry not found: ${entryId}`);
      }

      const nextStatus =
        patch.status !== undefined
          ? entryStatusSchema.parse(patch.status)
          : existing.status;

      const now = patch.now ?? new Date().toISOString();

      // Track user modifications on template-derived entries per Spec v1.2 §7
      const touchedTemplateFields: string[] = [];
      if (existing.templateEntryId) {
        for (const field of TEMPLATE_TRACKED_FIELDS) {
          if (patch[field] !== undefined) {
            touchedTemplateFields.push(field);
          }
        }
      }

      const mergedModifiedFields =
        touchedTemplateFields.length > 0
          ? Array.from(
              new Set([
                ...(existing.userModifiedFields ?? []),
                ...touchedTemplateFields
              ])
            )
          : existing.userModifiedFields;

      const next: CollectionEntry = {
        ...existing,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.sortOrder !== undefined
          ? { sortOrder: patch.sortOrder }
          : {}),
        status: nextStatus,
        description:
          patch.description === null
            ? undefined
            : patch.description !== undefined
              ? patch.description
              : existing.description,
        placeId:
          patch.placeId === null
            ? undefined
            : patch.placeId !== undefined
              ? patch.placeId
              : existing.placeId,
        attributes:
          patch.attributes === null
            ? undefined
            : patch.attributes !== undefined
              ? patch.attributes
              : existing.attributes,
        checkinRadiusMeters:
          patch.checkinRadiusMeters === null
            ? undefined
            : patch.checkinRadiusMeters !== undefined
              ? patch.checkinRadiusMeters
              : existing.checkinRadiusMeters,
        isUserModified:
          touchedTemplateFields.length > 0 ? true : existing.isUserModified,
        userModifiedFields: mergedModifiedFields,
        userModifiedAt:
          touchedTemplateFields.length > 0 ? now : existing.userModifiedAt,
        updatedAt: now
      };

      return repos.entries.update(next);
    },

    async setEntryStatus(
      entryId: UUID,
      status: EntryStatus,
      now?: ISODateTime
    ): Promise<CollectionEntry> {
      const validStatus = entryStatusSchema.parse(status);
      return this.updateEntry(entryId, { status: validStatus, now });
    },

    async deleteEntry(
      entryId: UUID,
      options: DeleteEntryOptions = {}
    ): Promise<DeleteEntryResult> {
      const keepMedia = options.keepMedia ?? false;
      const deletedAt = options.deletedAt ?? new Date().toISOString();
      const candidateMediaIds = new Set<UUID>();
      let softDeletedVisitCount = 0;

      const deleted = await repos.runTransaction(async () => {
        const existing = await repos.entries.getById(entryId);
        if (!existing) {
          return false;
        }

        const [entryMediaLinks, visits] = await Promise.all([
          repos.entryMedia.listByEntry(entryId),
          repos.visits.listActiveByEntry(entryId)
        ]);

        for (const link of entryMediaLinks) {
          candidateMediaIds.add(link.mediaId);
        }

        for (const visit of visits) {
          const visitMediaLinks = await repos.visitMedia.listByVisit(visit.id);
          for (const vLink of visitMediaLinks) {
            candidateMediaIds.add(vLink.mediaId);
          }
          await repos.visitMedia.softDeleteByVisit(visit.id, deletedAt);
          const vDeleted = await repos.visits.softDelete(visit.id, deletedAt);
          if (vDeleted) {
            softDeletedVisitCount += 1;
          }
        }

        await repos.entryMedia.softDeleteByEntry(entryId, deletedAt);
        await repos.entryTags.softDeleteByEntry(entryId, deletedAt);
        await repos.fieldValues.softDeleteByEntry(entryId, deletedAt);

        return repos.entries.softDelete(entryId, deletedAt);
      });

      const mediaResults: Record<UUID, DeleteMediaResult> = {};
      if (deleted && !keepMedia) {
        for (const mediaId of candidateMediaIds) {
          mediaResults[mediaId] = await mediaService.deleteIfUnreferenced(
            mediaId,
            { deletedAt }
          );
        }
      }

      return {
        deleted,
        softDeletedVisitCount,
        mediaResults
      };
    }
  };
}
