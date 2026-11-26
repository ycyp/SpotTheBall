import { DEFAULT_COMPLETION_STATUSES } from "./constants.js";
import { isVisited } from "./status.js";
import type {
  CollectionEntry,
  CompletionKey,
  CompletionStats,
  Visit
} from "./types.js";

/**
 * Determines whether a single CollectionEntry counts toward collection completion
 * per Spec v1.2 §4.3 & DATABASE_SCHEMA.md §5.
 *
 * - Soft-deleted entries never count.
 * - Entries with status === "excluded" never count (even if Visits exist).
 * - "visited" checks derived isVisited(visits, entry.id), never entry.status.
 */
export function isEntryCompleted(
  entry: CollectionEntry,
  visits: readonly Visit[],
  completionStatuses: readonly CompletionKey[] = DEFAULT_COMPLETION_STATUSES
): boolean {
  if (entry.deletedAt || entry.status === "excluded") {
    return false;
  }

  const keySet = new Set<CompletionKey>(completionStatuses);

  if (keySet.has("visited") && isVisited(visits, entry.id)) {
    return true;
  }

  return keySet.has(entry.status);
}

/**
 * Calculates collection completion rate per Spec v1.2 §4.3:
 *   rate = completedCount / (totalActive - excludedCount)
 *
 * - Soft-deleted entries are excluded from both numerator and denominator.
 * - Excluded entries are excluded from both numerator and denominator.
 * - Each eligible entry contributes at most +1 to completedCount, regardless of
 *   multiple Visits or matching multiple completionStatuses (e.g. visited + collected).
 * - When eligibleCount === 0, rate and percentage are null (UI displays "—").
 */
export function calculateCompletion(
  entries: readonly CollectionEntry[],
  visits: readonly Visit[],
  completionStatuses: readonly CompletionKey[] = DEFAULT_COMPLETION_STATUSES
): CompletionStats {
  const activeEntries = entries.filter((entry) => !entry.deletedAt);
  const totalActive = activeEntries.length;

  let excludedCount = 0;
  let eligibleCount = 0;
  let completedCount = 0;

  const activeVisitedEntryIds = new Set<string>();
  for (const visit of visits) {
    if (!visit.deletedAt) {
      activeVisitedEntryIds.add(visit.entryId);
    }
  }

  const keySet = new Set<CompletionKey>(completionStatuses);
  const countVisited = keySet.has("visited");

  for (const entry of activeEntries) {
    if (entry.status === "excluded") {
      excludedCount += 1;
      continue;
    }

    eligibleCount += 1;

    const matchedByVisit = countVisited && activeVisitedEntryIds.has(entry.id);
    const matchedByStatus = keySet.has(entry.status);

    if (matchedByVisit || matchedByStatus) {
      completedCount += 1;
    }
  }

  const rate = eligibleCount === 0 ? null : completedCount / eligibleCount;
  const percentage =
    rate === null ? null : Math.round(rate * 10000) / 100;

  return {
    totalActive,
    excludedCount,
    eligibleCount,
    completedCount,
    rate,
    percentage
  };
}
