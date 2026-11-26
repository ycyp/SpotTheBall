import { describe, expect, it } from "vitest";
import {
  calculateCompletion,
  isEntryCompleted,
  markVisitedManual,
  softDeleteVisit
} from "../src/index.js";
import { FIXED_NOW, makeEntry, makeVisit } from "./helpers.js";

describe("Completion rate calculation (Spec v1.2 §4.3)", () => {
  it("returns null rate when there are no eligible entries", () => {
    expect(calculateCompletion([], [])).toEqual({
      totalActive: 0,
      excludedCount: 0,
      eligibleCount: 0,
      completedCount: 0,
      rate: null,
      percentage: null
    });

    const excluded = makeEntry({ status: "excluded" });
    const deleted = makeEntry({ status: "collected", deletedAt: FIXED_NOW });
    expect(calculateCompletion([excluded, deleted], [])).toEqual({
      totalActive: 1,
      excludedCount: 1,
      eligibleCount: 0,
      completedCount: 0,
      rate: null,
      percentage: null
    });
  });

  it("counts multiple visits to the same entry only once (+1)", () => {
    const e1 = makeEntry({ title: "松江城", status: "not_visited" });
    const e2 = makeEntry({ title: "姬路城", status: "not_visited" });

    const v1 = markVisitedManual(e1, { now: FIXED_NOW }).visit;
    const v2 = markVisitedManual(e1, { now: FIXED_NOW }).visit;

    const stats = calculateCompletion([e1, e2], [v1, v2]);
    expect(stats.eligibleCount).toBe(2);
    expect(stats.completedCount).toBe(1);
    expect(stats.rate).toBe(0.5);
    expect(stats.percentage).toBe(50);
  });

  it("counts an entry that is both collected and visited only once (+1)", () => {
    const e1 = makeEntry({ status: "collected" });
    const e2 = makeEntry({ status: "not_visited" });
    const v1 = makeVisit(e1.id);

    const stats = calculateCompletion([e1, e2], [v1], ["visited", "collected"]);
    expect(stats.eligibleCount).toBe(2);
    expect(stats.completedCount).toBe(1);
    expect(stats.rate).toBe(0.5);
  });

  it("excludes 'excluded' entries from both numerator and denominator, even if visited", () => {
    const e1 = makeEntry({ status: "not_visited" });
    const e2 = makeEntry({ status: "excluded" });
    const v1 = makeVisit(e1.id);
    const v2 = makeVisit(e2.id);

    expect(isEntryCompleted(e2, [v2], ["visited", "collected", "excluded"])).toBe(
      false
    );

    const stats = calculateCompletion([e1, e2], [v1, v2]);
    expect(stats.totalActive).toBe(2);
    expect(stats.excludedCount).toBe(1);
    expect(stats.eligibleCount).toBe(1);
    expect(stats.completedCount).toBe(1);
    expect(stats.rate).toBe(1);
    expect(stats.percentage).toBe(100);
  });

  it("excludes soft-deleted entries and soft-deleted visits", () => {
    const active = makeEntry({ status: "not_visited" });
    const deleted = makeEntry({ status: "collected", deletedAt: FIXED_NOW });
    const deletedVisit = softDeleteVisit(makeVisit(active.id), FIXED_NOW);
    const visitOnDeleted = makeVisit(deleted.id);

    const stats = calculateCompletion(
      [active, deleted],
      [deletedVisit, visitOnDeleted]
    );
    expect(stats.totalActive).toBe(1);
    expect(stats.eligibleCount).toBe(1);
    expect(stats.completedCount).toBe(0);
    expect(stats.rate).toBe(0);
  });

  it("updates completion correctly after deleting the last visit", () => {
    const notVisitedEntry = makeEntry({ status: "not_visited" });
    const collectedEntry = makeEntry({ status: "collected" });

    const vNotVisited = makeVisit(notVisitedEntry.id);
    const vCollected = makeVisit(collectedEntry.id);

    const before = calculateCompletion(
      [notVisitedEntry, collectedEntry],
      [vNotVisited, vCollected],
      ["visited", "collected"]
    );
    expect(before.completedCount).toBe(2);

    // Soft-delete both visits
    const afterDefault = calculateCompletion(
      [notVisitedEntry, collectedEntry],
      [
        softDeleteVisit(vNotVisited, FIXED_NOW),
        softDeleteVisit(vCollected, FIXED_NOW)
      ],
      ["visited", "collected"]
    );
    // notVisitedEntry drops, collectedEntry stays completed because status is still collected
    expect(afterDefault.completedCount).toBe(1);
    expect(afterDefault.rate).toBe(0.5);

    // Under visited-only completionStatuses, deleting visits drops both to 0
    const afterVisitedOnly = calculateCompletion(
      [notVisitedEntry, collectedEntry],
      [
        softDeleteVisit(vNotVisited, FIXED_NOW),
        softDeleteVisit(vCollected, FIXED_NOW)
      ],
      ["visited"]
    );
    expect(afterVisitedOnly.completedCount).toBe(0);
    expect(afterVisitedOnly.rate).toBe(0);
  });

  it("respects custom completionStatuses (location-only vs inventory-only)", () => {
    const visitedOnly = makeEntry({ status: "not_visited" });
    const collectedOnly = makeEntry({ status: "collected" });
    const planned = makeEntry({ status: "planned" });
    const visit = makeVisit(visitedOnly.id);

    const locationStats = calculateCompletion(
      [visitedOnly, collectedOnly, planned],
      [visit],
      ["visited"]
    );
    expect(locationStats.completedCount).toBe(1);
    expect(locationStats.eligibleCount).toBe(3);

    const inventoryStats = calculateCompletion(
      [visitedOnly, collectedOnly, planned],
      [visit],
      ["collected"]
    );
    expect(inventoryStats.completedCount).toBe(1);
    expect(inventoryStats.eligibleCount).toBe(3);
  });
});
