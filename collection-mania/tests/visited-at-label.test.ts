import { describe, expect, it } from "vitest";
import { formatVisitedAtWithOffset } from "../apps/web/src/lib/visited-at-label.js";

describe("formatVisitedAtWithOffset (EntryDetail / Timeline visit time label)", () => {
  it("keeps the previous display for UTC (Z) values", () => {
    expect(formatVisitedAtWithOffset("2026-10-01T12:00:00.000Z")).toBe(
      "2026-10-01 12:00:00 UTC"
    );
    expect(formatVisitedAtWithOffset("2026-10-01T12:00:00Z")).toBe(
      "2026-10-01 12:00:00 UTC"
    );
  });

  it("shows the recorded wall-clock time with its own offset instead of a false UTC label", () => {
    expect(formatVisitedAtWithOffset("2026-10-01T19:00:00+09:00")).toBe(
      "2026-10-01 19:00:00 UTC+09:00"
    );
    expect(formatVisitedAtWithOffset("2026-10-01T11:00:00-02:00")).toBe(
      "2026-10-01 11:00:00 UTC-02:00"
    );
    expect(formatVisitedAtWithOffset("2026-10-01T19:00:00+0900")).toBe(
      "2026-10-01 19:00:00 UTC+09:00"
    );
  });

  it("returns values that are not ISO datetimes unchanged", () => {
    expect(formatVisitedAtWithOffset("not a date")).toBe("not a date");
    expect(formatVisitedAtWithOffset("")).toBe("");
  });
});