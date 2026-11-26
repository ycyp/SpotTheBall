import {
  DEFAULT_COMPLETION_STATUSES,
  calculateCompletion,
  createId,
  type Collection,
  type UUID
} from "@collection-mania/core";
import type { DeleteMediaResult } from "@collection-mania/media";
import type {
  CollectionProgress,
  CollectionUseCases,
  CreateCollectionInput,
  DeleteCollectionOptions,
  DeleteCollectionResult,
  UpdateCollectionPatch,
  UseCasesDeps
} from "./types.js";

export function createCollectionUseCases(
  deps: UseCasesDeps
): CollectionUseCases {
  const { repos, mediaService } = deps;

  return {
    async createCollection(input: CreateCollectionInput): Promise<Collection> {
      const now = input.now ?? new Date().toISOString();
      const collection: Collection = {
        id: input.id ?? createId(),
        name: input.name,
        collectionType: input.collectionType,
        completionStatuses: input.completionStatuses ?? [
          ...DEFAULT_COMPLETION_STATUSES
        ],
        visibility: input.visibility ?? "private",
        createdAt: now,
        updatedAt: now,
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.categoryId !== undefined
          ? { categoryId: input.categoryId }
          : {}),
        ...(input.templateId !== undefined
          ? { templateId: input.templateId }
          : {}),
        ...(input.templateVersion !== undefined
          ? { templateVersion: input.templateVersion }
          : {}),
        ...(input.coverMediaId !== undefined
          ? { coverMediaId: input.coverMediaId }
          : {})
      };

      return repos.collections.create(collection);
    },

    async getCollection(id: UUID): Promise<Collection | undefined> {
      return repos.collections.getById(id);
    },

    async listCollections(): Promise<Collection[]> {
      return repos.collections.list();
    },

    async updateCollection(
      id: UUID,
      patch: UpdateCollectionPatch
    ): Promise<Collection> {
      const existing = await repos.collections.getById(id);
      if (!existing) {
        throw new Error(`Collection not found: ${id}`);
      }

      const now = patch.now ?? new Date().toISOString();
      const next: Collection = {
        ...existing,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.collectionType !== undefined
          ? { collectionType: patch.collectionType }
          : {}),
        ...(patch.completionStatuses !== undefined
          ? { completionStatuses: patch.completionStatuses }
          : {}),
        ...(patch.visibility !== undefined
          ? { visibility: patch.visibility }
          : {}),
        description:
          patch.description === null
            ? undefined
            : patch.description !== undefined
              ? patch.description
              : existing.description,
        categoryId:
          patch.categoryId === null
            ? undefined
            : patch.categoryId !== undefined
              ? patch.categoryId
              : existing.categoryId,
        coverMediaId:
          patch.coverMediaId === null
            ? undefined
            : patch.coverMediaId !== undefined
              ? patch.coverMediaId
              : existing.coverMediaId,
        updatedAt: now
      };

      return repos.collections.update(next);
    },

    async deleteCollection(
      id: UUID,
      options: DeleteCollectionOptions = {}
    ): Promise<DeleteCollectionResult> {
      const cascadeEntries = options.cascadeEntries ?? true;
      const keepMedia = options.keepMedia ?? false;
      const deletedAt = options.deletedAt ?? new Date().toISOString();

      const candidateMediaIds = new Set<UUID>();
      let softDeletedEntryCount = 0;
      let softDeletedVisitCount = 0;

      const deleted = await repos.runTransaction(async () => {
        const collection = await repos.collections.getById(id);
        if (!collection) {
          return false;
        }

        if (collection.coverMediaId) {
          candidateMediaIds.add(collection.coverMediaId);
        }

        if (cascadeEntries) {
          const entries = await repos.entries.listByCollection(id);
          for (const entry of entries) {
            const [entryMediaLinks, visits] = await Promise.all([
              repos.entryMedia.listByEntry(entry.id),
              repos.visits.listActiveByEntry(entry.id)
            ]);

            for (const link of entryMediaLinks) {
              candidateMediaIds.add(link.mediaId);
            }

            for (const visit of visits) {
              const visitMediaLinks = await repos.visitMedia.listByVisit(
                visit.id
              );
              for (const vLink of visitMediaLinks) {
                candidateMediaIds.add(vLink.mediaId);
              }
              await repos.visitMedia.softDeleteByVisit(visit.id, deletedAt);
              const vDeleted = await repos.visits.softDelete(
                visit.id,
                deletedAt
              );
              if (vDeleted) {
                softDeletedVisitCount += 1;
              }
            }

            await repos.entryMedia.softDeleteByEntry(entry.id, deletedAt);
            await repos.entryTags.softDeleteByEntry(entry.id, deletedAt);
            await repos.fieldValues.softDeleteByEntry(entry.id, deletedAt);
            const eDeleted = await repos.entries.softDelete(
              entry.id,
              deletedAt
            );
            if (eDeleted) {
              softDeletedEntryCount += 1;
            }
          }
        }

        return repos.collections.softDelete(id, deletedAt);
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
        softDeletedEntryCount,
        softDeletedVisitCount,
        mediaResults
      };
    },

    async getCollectionProgress(
      collectionId: UUID
    ): Promise<CollectionProgress | undefined> {
      const collection = await repos.collections.getById(collectionId);
      if (!collection) {
        return undefined;
      }

      const entries = await repos.entries.listByCollection(collectionId);
      const visitsPerEntry = await Promise.all(
        entries.map((entry) => repos.visits.listActiveByEntry(entry.id))
      );
      const visits = visitsPerEntry.flat();
      const stats = calculateCompletion(
        entries,
        visits,
        collection.completionStatuses
      );

      return { collection, stats };
    },

    async listCollectionsWithProgress(): Promise<CollectionProgress[]> {
      const collections = await repos.collections.list();
      const results: CollectionProgress[] = [];

      for (const collection of collections) {
        const entries = await repos.entries.listByCollection(collection.id);
        const visitsPerEntry = await Promise.all(
          entries.map((entry) => repos.visits.listActiveByEntry(entry.id))
        );
        const stats = calculateCompletion(
          entries,
          visitsPerEntry.flat(),
          collection.completionStatuses
        );
        results.push({ collection, stats });
      }

      return results;
    }
  };
}
