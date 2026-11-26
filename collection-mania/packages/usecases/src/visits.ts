import {
  afterVisitDeleted,
  markVisitedManual as coreMarkVisitedManual,
  projectEntryDisplay,
  type ManualVisitInput,
  type UUID,
  type Visit
} from "@collection-mania/core";
import type { DeleteMediaResult } from "@collection-mania/media";
import type {
  DeleteVisitOptions,
  DeleteVisitResult,
  MarkVisitedManualUseCaseResult,
  UseCasesDeps,
  VisitUseCases
} from "./types.js";

export function createVisitUseCases(deps: UseCasesDeps): VisitUseCases {
  const { repos, mediaService } = deps;

  return {
    /**
     * Spec v1.2 §4.2 Rules 2 & 6:
     * Calls @collection-mania/core markVisitedManual to create a manual Visit
     * without modifying CollectionEntry.status (collected / excluded stay intact).
     */
    async markVisitedManual(
      entryId: UUID,
      input: ManualVisitInput = {}
    ): Promise<MarkVisitedManualUseCaseResult> {
      return repos.runTransaction(async () => {
        const entry = await repos.entries.getById(entryId);
        if (!entry) {
          throw new Error(`CollectionEntry not found: ${entryId}`);
        }

        const { visit } = coreMarkVisitedManual(entry, input);
        const createdVisit = await repos.visits.create(visit);
        const activeVisits = await repos.visits.listActiveByEntry(entry.id);

        return {
          entry,
          visit: createdVisit,
          display: projectEntryDisplay(entry, activeVisits)
        };
      });
    },

    /**
     * Spec v1.2 §4.2 Rule 4 & DATABASE_SCHEMA.md §6:
     * Soft-deletes the Visit and its visit_media links in one transaction.
     * Never alters Entry.status; deleting the last Visit sets isVisited=false
     * while preserving persisted status (not_visited / planned / collected / excluded).
     */
    async deleteVisit(
      visitId: UUID,
      options: DeleteVisitOptions = {}
    ): Promise<DeleteVisitResult> {
      const keepMedia = options.keepMedia ?? false;
      const deletedAt = options.deletedAt ?? new Date().toISOString();
      const candidateMediaIds = new Set<UUID>();

      const txResult = await repos.runTransaction(async () => {
        const existing = await repos.visits.getById(visitId);
        if (!existing) {
          return { deleted: false as const };
        }

        const visitMediaLinks = await repos.visitMedia.listByVisit(visitId);
        for (const link of visitMediaLinks) {
          candidateMediaIds.add(link.mediaId);
        }

        await repos.visitMedia.softDeleteByVisit(visitId, deletedAt);
        const deleted = await repos.visits.softDelete(visitId, deletedAt);
        if (!deleted) {
          return { deleted: false as const };
        }

        const entry = await repos.entries.getById(existing.entryId);
        if (!entry) {
          return { deleted: true as const };
        }

        const remainingVisits = await repos.visits.listActiveByEntry(entry.id);
        const reconciled = afterVisitDeleted(entry, remainingVisits);

        return {
          deleted: true as const,
          entry: reconciled.entry,
          display: reconciled.display
        };
      });

      const mediaResults: Record<UUID, DeleteMediaResult> = {};
      if (txResult.deleted && !keepMedia) {
        for (const mediaId of candidateMediaIds) {
          mediaResults[mediaId] = await mediaService.deleteIfUnreferenced(
            mediaId,
            { deletedAt }
          );
        }
      }

      if (!txResult.deleted) {
        return {
          deleted: false,
          visitId,
          mediaResults
        };
      }

      return {
        deleted: true,
        visitId,
        ...(txResult.entry !== undefined ? { entry: txResult.entry } : {}),
        ...(txResult.display !== undefined
          ? { display: txResult.display }
          : {}),
        mediaResults
      };
    },

    async listVisitsByEntry(entryId: UUID): Promise<Visit[]> {
      return repos.visits.listActiveByEntry(entryId);
    }
  };
}
