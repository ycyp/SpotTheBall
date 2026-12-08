import { compareIsoDateTimes, type Visit } from "@collection-mania/core";

/**
 * Orders Visits oldest first by the instant they happened.
 *
 * `visitedAt` is validated by `isoDateTimeSchema` (`datetime({ offset: true })`),
 * so values may carry different UTC offsets (e.g. restored from a .collectbox
 * made on another device). Comparing the strings — in JS or via SQL
 * `ORDER BY visited_at` — would then mis-order them, so compare parsed instants
 * via core's compareIsoDateTimes (falls back to string order if unparseable).
 * Array.prototype.sort is stable, so equal instants keep their input order.
 */
export function sortVisitsByVisitedAtAsc<T extends Pick<Visit, "visitedAt">>(
  visits: T[]
): T[] {
  return visits.sort((a, b) => compareIsoDateTimes(a.visitedAt, b.visitedAt));
}
