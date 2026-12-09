/**
 * Formats a stored `visitedAt` for display as its own wall-clock time plus the
 * UTC offset it was recorded with.
 *
 * `visitedAt` is an ISO 8601 string that may carry any offset
 * (`isoDateTimeSchema` = `datetime({ offset: true })`, e.g. restored from a
 * .collectbox made on another device). Showing the first 19 characters and
 * appending "UTC" mislabels offset values such as `2026-10-01T19:00:00+09:00`
 * (really 10:00Z), so the offset is shown as written instead: `Z` → `UTC`,
 * `+09:00` → `UTC+09:00`. The stored string is never converted or rewritten;
 * anything that does not look like an ISO datetime is returned unchanged.
 */
const ISO_DATE_TIME_WITH_OFFSET =
  /^(\d{4}-\d{2}-\d{2})[Tt](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?([Zz]|[+-]\d{2}:?\d{2})$/;

export function formatVisitedAtWithOffset(visitedAt: string): string {
  const match = ISO_DATE_TIME_WITH_OFFSET.exec(visitedAt);
  if (!match) return visitedAt;
  const [, date, time, offset] = match;
  const label =
    offset === undefined || offset.toUpperCase() === "Z"
      ? "UTC"
      : `UTC${normalizeOffset(offset)}`;
  return `${date} ${time} ${label}`;
}

function normalizeOffset(offset: string): string {
  return offset.includes(":")
    ? offset
    : `${offset.slice(0, 3)}:${offset.slice(3)}`;
}
