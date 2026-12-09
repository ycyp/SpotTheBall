import { compareIsoDateTimes, type Visit } from "@collection-mania/core";

/**
 * Orders Visits oldest first by the instant they happened.
 *
 * `visitedAt` is validated by `isoDateTimeSchema` (`datetime({ offset: true })`),
 * so values may carry different UTC offsets (e.g. restored from a .collectbox
 * made on another device). Comparing the strings — in JS or via SQL
 * `ORDER BY visited_at` — would then mis-order them, so compare parsed instants
 * via core's compareIsoDateTimes (falls back to string order if unparseable).
 *
 * Visits at the same instant (e.g. `2026-10-01T12:00:00.000Z` and
 * `2026-10-01T21:00:00+09:00`) are tie-broken by `id` (ordinal string
 * comparison), so Dexie (IndexedDB index order in) and SQLite (SQL string
 * `ORDER BY` in) return them in the same order regardless of input order.
 */
export function sortVisitsByVisitedAtAsc<
  T extends Pick<Visit, "visitedAt" | "id">
>(visits: T[]): T[] {
  return visits.sort((a, b) => {
    const byInstant = compareIsoDateTimes(a.visitedAt, b.visitedAt);
    if (byInstant !== 0) return byInstant;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });
}
