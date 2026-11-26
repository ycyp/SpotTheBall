import { describe, expect, it } from "vitest";
import {
  afterVisitDeleted,
  countActiveVisits,
  createId,
  getActiveVisits,
  isUuidV7,
  isVisited,
  markVisitedManual,
  projectEntryDisplay,
  softDeleteVisit,
  type EntryStatus
} from "../src/index.js";
import { FIXED_NOW, makeEntry, makeVisit } from "./helpers.js";

describe("Visit & EntryStatus consistency rules (Spec v1.2 §4)", () => {
  it("treats an entry with no visits as not visited", () => {
    const entry = makeEntry({ status: "not_visited" });

    expect(isVisited([], entry.id)).toBe(false);
    expect(countActiveVisits([], entry.id)).toBe(0);

    const display = projectEntryDisplay(entry, []);
    expect(display).toEqual({
      entryId: entry.id,
      status: "not_visited",
      isVisited: false,
      visitCount: 0,
      isCollected: false,
      isPlanned: false,
      isExcluded: false,
      badges: ["not_visited"]
    });
  });

  it("ignores soft-deleted visits and visits belonging to other entries", () => {
    const entry = makeEntry();
    const otherEntryId = createId();
    const deletedVisit = softDeleteVisit(
      makeVisit(entry.id),
      "2026-11-27T01:00:00.000Z"
    );
    const otherVisit = makeVisit(otherEntryId);

    expect(getActiveVisits([deletedVisit, otherVisit], entry.id)).toEqual([]);
    expect(isVisited([deletedVisit, otherVisit], entry.id)).toBe(false);
    expect(countActiveVisits([deletedVisit, otherVisit], entry.id)).toBe(0);
  });

  it.each<EntryStatus>(["not_visited", "planned", "collected", "excluded"])(
    "markVisitedManual creates a manual Visit without altering entry.status (%s)",
    (initialStatus) => {
      const entry = makeEntry({ status: initialStatus });

      const result = markVisitedManual(entry, {
        visitedAt: "2026-11-27T02:30:00.000Z",
        timezone: "Asia/Tokyo",
        notes: "第一次造訪",
        rating: 5,
        now: FIXED_NOW
      });

      expect(result.entry).toBe(entry);
      expect(result.entry.status).toBe(initialStatus);
      expect(isUuidV7(result.visit.id)).toBe(true);
      expect(result.visit.entryId).toBe(entry.id);
      expect(result.visit.checkinMethod).toBe("manual");
      expect(result.visit.visitedAt).toBe("2026-11-27T02:30:00.000Z");
      expect(result.visit.timezone).toBe("Asia/Tokyo");
      expect(result.visit.notes).toBe("第一次造訪");
      expect(result.visit.rating).toBe(5);
      expect(result.visit.deletedAt).toBeUndefined();
    }
  );

  it("shows both collected and visited simultaneously when entry is collected and has visits", () => {
    const entry = makeEntry({ status: "collected" });
    const first = markVisitedManual(entry, {
      visitedAt: "2026-05-01T10:00:00.000Z",
      now: FIXED_NOW
    });
    const second = markVisitedManual(entry, {
      visitedAt: "2026-10-01T10:00:00.000Z",
      now: FIXED_NOW
    });

    const display = projectEntryDisplay(entry, [first.visit, second.visit]);

    expect(entry.status).toBe("collected");
    expect(display.status).toBe("collected");
    expect(display.isCollected).toBe(true);
    expect(display.isVisited).toBe(true);
    expect(display.visitCount).toBe(2);
    expect(display.badges).toEqual(["collected", "visited"]);
  });

  it("projects not_visited / planned with visits as visited while keeping stored status", () => {
    const plannedEntry = makeEntry({ status: "planned" });
    const { visit } = markVisitedManual(plannedEntry, { now: FIXED_NOW });

    const display = projectEntryDisplay(plannedEntry, [visit]);
    expect(display.status).toBe("planned");
    expect(display.isPlanned).toBe(true);
    expect(display.isVisited).toBe(true);
    expect(display.visitCount).toBe(1);
    expect(display.badges).toEqual(["visited"]);
  });

  it("keeps excluded badge while still exposing visit history on excluded entries", () => {
    const excludedEntry = makeEntry({ status: "excluded" });
    const { visit } = markVisitedManual(excludedEntry, { now: FIXED_NOW });

    const display = projectEntryDisplay(excludedEntry, [visit]);
    expect(display.status).toBe("excluded");
    expect(display.isExcluded).toBe(true);
    expect(display.isVisited).toBe(true);
    expect(display.visitCount).toBe(1);
    expect(display.badges).toEqual(["excluded"]);
  });

  it("reverts to original stored status when the last active visit is deleted (including collected & planned)", () => {
    const collectedEntry = makeEntry({ status: "collected" });
    const plannedEntry = makeEntry({ status: "planned" });
    const notVisitedEntry = makeEntry({ status: "not_visited" });

    const v1 = markVisitedManual(collectedEntry, { now: FIXED_NOW }).visit;
    const v2 = markVisitedManual(collectedEntry, { now: FIXED_NOW }).visit;

    // Deleting 1 of 2 visits keeps isVisited true
    const afterFirstDelete = afterVisitDeleted(collectedEntry, [
      softDeleteVisit(v1, "2026-11-27T03:00:00.000Z"),
      v2
    ]);
    expect(afterFirstDelete.entry.status).toBe("collected");
    expect(afterFirstDelete.display.isVisited).toBe(true);
    expect(afterFirstDelete.display.visitCount).toBe(1);
    expect(afterFirstDelete.display.badges).toEqual(["collected", "visited"]);

    // Deleting last active visit reverts isVisited to false, keeping collected intact
    const afterLastDeleteCollected = afterVisitDeleted(collectedEntry, [
      softDeleteVisit(v1, "2026-11-27T03:00:00.000Z"),
      softDeleteVisit(v2, "2026-11-27T04:00:00.000Z")
    ]);
    expect(afterLastDeleteCollected.entry.status).toBe("collected");
    expect(afterLastDeleteCollected.display.isVisited).toBe(false);
    expect(afterLastDeleteCollected.display.isCollected).toBe(true);
    expect(afterLastDeleteCollected.display.visitCount).toBe(0);
    expect(afterLastDeleteCollected.display.badges).toEqual(["collected"]);

    // Deleting last visit on planned entry returns to planned
    const afterLastDeletePlanned = afterVisitDeleted(plannedEntry, []);
    expect(afterLastDeletePlanned.entry.status).toBe("planned");
    expect(afterLastDeletePlanned.display.isVisited).toBe(false);
    expect(afterLastDeletePlanned.display.badges).toEqual(["planned"]);

    // Deleting last visit on not_visited entry returns to not_visited
    const afterLastDeleteNotVisited = afterVisitDeleted(notVisitedEntry, []);
    expect(afterLastDeleteNotVisited.entry.status).toBe("not_visited");
    expect(afterLastDeleteNotVisited.display.isVisited).toBe(false);
    expect(afterLastDeleteNotVisited.display.badges).toEqual(["not_visited"]);
  });

  it("rejects recording a manual visit on a soft-deleted entry or with invalid rating", () => {
    const deletedEntry = makeEntry({ deletedAt: FIXED_NOW });
    expect(() => markVisitedManual(deletedEntry)).toThrow();

    const activeEntry = makeEntry();
    expect(() => markVisitedManual(activeEntry, { rating: 0 })).toThrow();
    expect(() => markVisitedManual(activeEntry, { rating: 6 })).toThrow();
  });
});
