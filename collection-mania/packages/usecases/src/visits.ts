import {
  compareIsoDateTimes,
  GpsCheckinError,
  afterVisitDeleted,
  markVisitedGps as coreMarkVisitedGps,
  markVisitedManual as coreMarkVisitedManual,
  projectEntryDisplay,
  type ManualVisitInput,
  type Place,
  type UUID,
  type Visit
} from "@collection-mania/core";
import { LocationError } from "@collection-mania/location";
import type { DeleteMediaResult } from "@collection-mania/media";
import type {
  DeleteVisitOptions,
  DeleteVisitResult,
  MarkVisitedGpsInput,
  MarkVisitedGpsUseCaseResult,
  MarkVisitedManualUseCaseResult,
  TimelineVisitItem,
  UseCasesDeps,
  VisitUseCases
} from "./types.js";

function hasValidCoordinates(place: Place | undefined): place is Place & {
  latitude: number;
  longitude: number;
} {
  return (
    Boolean(place) &&
    typeof place?.latitude === "number" &&
    typeof place?.longitude === "number" &&
    Number.isFinite(place.latitude) &&
    Number.isFinite(place.longitude)
  );
}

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
     * Spec v1.2 §4.2 Rule 1 & §8.2:
     * Reads Entry + Place + AppSettings -> acquires GPS position via LocationProvider
     * -> evaluates distance & accuracy via @collection-mania/core markVisitedGps
     * -> persists Visit (checkinMethod="gps") ONLY when eligible.
     *
     * - Rejects entries without an active Place or coordinates before invoking geolocation.
     * - Never modifies CollectionEntry.status (collected / excluded stay intact).
     */
    async markVisitedGps(
      entryId: UUID,
      input: MarkVisitedGpsInput = {}
    ): Promise<MarkVisitedGpsUseCaseResult> {
      const entry = await repos.entries.getById(entryId);
      if (!entry) {
        throw new Error(`CollectionEntry not found: ${entryId}`);
      }

      const place = entry.placeId
        ? await repos.places.getById(entry.placeId)
        : undefined;
      if (!hasValidCoordinates(place)) {
        throw new GpsCheckinError(
          "PLACE_MISSING_COORDINATES",
          "此項目沒有設定地點座標，無法使用 GPS 打卡，請改用手動補登。"
        );
      }

      const provider = input.locationProvider ?? deps.locationProvider;
      if (!provider) {
        throw new LocationError(
          "UNSUPPORTED",
          "尚未設定定位服務，請改用手動補登。"
        );
      }

      const settings = await repos.settings.get();

      // Acquire GPS reading outside IndexedDB transaction to avoid IDB auto-commit
      const position = await provider.getCurrentPosition(input.positionOptions);

      return repos.runTransaction(async () => {
        const freshEntry = await repos.entries.getById(entryId);
        if (!freshEntry) {
          throw new Error(`CollectionEntry not found: ${entryId}`);
        }
        const freshPlace = freshEntry.placeId
          ? await repos.places.getById(freshEntry.placeId)
          : undefined;

        const { visit, eligibility } = coreMarkVisitedGps(
          freshEntry,
          freshPlace,
          {
            latitude: position.latitude,
            longitude: position.longitude,
            accuracy: position.accuracy,
            ...(input.visitedAt !== undefined
              ? { visitedAt: input.visitedAt }
              : {}),
            ...(input.timezone !== undefined
              ? { timezone: input.timezone }
              : {}),
            ...(input.notes !== undefined ? { notes: input.notes } : {}),
            ...(input.rating !== undefined ? { rating: input.rating } : {}),
            ...(input.now !== undefined ? { now: input.now } : {})
          },
          settings
        );

        const createdVisit = await repos.visits.create(visit);
        const activeVisits = await repos.visits.listActiveByEntry(
          freshEntry.id
        );

        return {
          entry: freshEntry,
          visit: createdVisit,
          display: projectEntryDisplay(freshEntry, activeVisits),
          eligibility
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
    },

    /**
     * Spec v1.2 §5.6:
     * Lists all active Visits across active Collections & Entries sorted newest first.
     */
    async listVisitTimeline(): Promise<TimelineVisitItem[]> {
      const [collections, entries, places, visits] = await Promise.all([
        repos.collections.list(),
        repos.entries.list(),
        repos.places.list(),
        repos.visits.list()
      ]);

      const collectionById = new Map(collections.map((c) => [c.id, c]));
      const entryById = new Map(entries.map((e) => [e.id, e]));
      const placeById = new Map(places.map((p) => [p.id, p]));

      const visitsByEntryId = new Map<UUID, Visit[]>();
      for (const visit of visits) {
        const list = visitsByEntryId.get(visit.entryId);
        if (list) {
          list.push(visit);
        } else {
          visitsByEntryId.set(visit.entryId, [visit]);
        }
      }

      const items: TimelineVisitItem[] = [];
      for (const visit of visits) {
        const entry = entryById.get(visit.entryId);
        if (!entry) {
          continue;
        }
        const collection = collectionById.get(entry.collectionId);
        if (!collection) {
          continue;
        }
        const place = entry.placeId ? placeById.get(entry.placeId) : undefined;
        const entryVisits = visitsByEntryId.get(entry.id) ?? [];

        items.push({
          visit,
          entry,
          collection,
          ...(place !== undefined ? { place } : {}),
          display: projectEntryDisplay(entry, entryVisits)
        });
      }

      // visitedAt may carry any UTC offset (isoDateTimeSchema allows offsets,
      // e.g. from a .collectbox made on another device), so compare instants
      // rather than strings. compareIsoDateTimes falls back to string order
      // if a value cannot be parsed, keeping the comparator consistent.
      return items.sort((a, b) =>
        compareIsoDateTimes(b.visit.visitedAt, a.visit.visitedAt)
      );
    }
  };
}
