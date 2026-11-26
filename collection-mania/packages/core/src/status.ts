import { createId } from "./id.js";
import { manualVisitInputSchema } from "./schemas.js";
import type {
  AfterVisitDeletedResult,
  CollectionEntry,
  EntryDisplayBadge,
  EntryDisplayProjection,
  ISODateTime,
  ManualVisitInput,
  ManualVisitResult,
  UUID,
  Visit
} from "./types.js";

/**
 * Returns non-deleted visits, optionally scoped to a specific entryId.
 */
export function getActiveVisits(
  visits: readonly Visit[],
  entryId?: UUID
): Visit[] {
  return visits.filter(
    (visit) => !visit.deletedAt && (entryId === undefined || visit.entryId === entryId)
  );
}

/**
 * Derived visited state per Spec v1.2 §4.1:
 * true iff at least one non-deleted Visit exists (for the given entryId if specified).
 */
export function isVisited(visits: readonly Visit[], entryId?: UUID): boolean {
  return visits.some(
    (visit) => !visit.deletedAt && (entryId === undefined || visit.entryId === entryId)
  );
}

export function countActiveVisits(
  visits: readonly Visit[],
  entryId?: UUID
): number {
  let count = 0;
  for (const visit of visits) {
    if (!visit.deletedAt && (entryId === undefined || visit.entryId === entryId)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Spec v1.2 §4.2 Rule 2 & 6:
 * Marking an entry as visited manually MUST create a Visit with checkinMethod="manual"
 * and MUST NOT mutate or overwrite CollectionEntry.status (including collected/excluded).
 */
export function markVisitedManual(
  entry: CollectionEntry,
  input: ManualVisitInput = {}
): ManualVisitResult {
  if (entry.deletedAt) {
    throw new Error("Cannot record a visit for a soft-deleted entry");
  }

  const parsed = manualVisitInputSchema.parse(input);
  const now: ISODateTime = parsed.now ?? new Date().toISOString();
  const visitedAt: ISODateTime = parsed.visitedAt ?? now;

  const visit: Visit = {
    id: parsed.id ?? createId(),
    entryId: entry.id,
    visitedAt,
    checkinMethod: "manual",
    createdAt: now,
    updatedAt: now,
    ...(parsed.timezone !== undefined ? { timezone: parsed.timezone } : {}),
    ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
    ...(parsed.rating !== undefined ? { rating: parsed.rating } : {})
  };

  return { entry, visit };
}

/**
 * Soft-deletes a Visit without mutating the original object.
 */
export function softDeleteVisit(
  visit: Visit,
  deletedAt: ISODateTime = new Date().toISOString()
): Visit {
  return {
    ...visit,
    deletedAt,
    updatedAt: deletedAt
  };
}

/**
 * Computes the display projection for a CollectionEntry + Visits per Spec v1.2 §4.2.
 * - Keeps persisted status intact (never converts status to "visited").
 * - When status === "collected" AND active Visit exists, exposes BOTH "collected" and "visited".
 * - When status === "excluded", badge is ["excluded"] while isVisited & visitCount remain readable for history.
 */
export function projectEntryDisplay(
  entry: CollectionEntry,
  visits: readonly Visit[]
): EntryDisplayProjection {
  const visitCount = countActiveVisits(visits, entry.id);
  const visited = visitCount > 0;
  const isCollected = entry.status === "collected";
  const isPlanned = entry.status === "planned";
  const isExcluded = entry.status === "excluded";

  let badges: EntryDisplayBadge[];
  if (isExcluded) {
    badges = ["excluded"];
  } else if (isCollected && visited) {
    badges = ["collected", "visited"];
  } else if (isCollected) {
    badges = ["collected"];
  } else if (visited) {
    badges = ["visited"];
  } else if (isPlanned) {
    badges = ["planned"];
  } else {
    badges = ["not_visited"];
  }

  return {
    entryId: entry.id,
    status: entry.status,
    isVisited: visited,
    visitCount,
    isCollected,
    isPlanned,
    isExcluded,
    badges
  };
}

/**
 * Spec v1.2 §4.2 Rule 4:
 * After deleting (or soft-deleting) a Visit, entry.status is NEVER modified;
 * if no active Visits remain, isVisited becomes false and the entry returns to its stored status.
 */
export function afterVisitDeleted(
  entry: CollectionEntry,
  remainingVisits: readonly Visit[]
): AfterVisitDeletedResult {
  return {
    entry,
    display: projectEntryDisplay(entry, remainingVisits)
  };
}
