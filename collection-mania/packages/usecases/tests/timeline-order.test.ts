import { describe, expect, it } from "vitest";
import { FIXED_NOW, setupUseCasesEnv } from "./helpers.js";

describe("VisitUseCases.listVisitTimeline ordering", () => {
  it("orders visits newest first by instant even when visitedAt uses different UTC offsets", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "跨時區球場巡禮",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const tokyo = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "東京巨蛋",
        now: FIXED_NOW
      });
      const taipei = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "臺北大巨蛋",
        now: FIXED_NOW
      });

      // 2026-10-01T10:00Z — largest wall-clock string, earliest instant
      const tokyoVisit = await env.useCases.visits.markVisitedManual(tokyo.id, {
        visitedAt: "2026-10-01T19:00:00+09:00",
        timezone: "Asia/Tokyo",
        now: FIXED_NOW
      });
      // 2026-10-01T12:00Z
      const utcVisit = await env.useCases.visits.markVisitedManual(taipei.id, {
        visitedAt: "2026-10-01T12:00:00.000Z",
        now: FIXED_NOW
      });
      // 2026-10-01T13:00Z — smallest wall-clock string, latest instant
      const lateVisit = await env.useCases.visits.markVisitedManual(taipei.id, {
        visitedAt: "2026-10-01T11:00:00-02:00",
        now: FIXED_NOW
      });

      const timeline = await env.useCases.visits.listVisitTimeline();
      expect(timeline.map((item) => item.visit.id)).toEqual([
        lateVisit.visit.id,
        utcVisit.visit.id,
        tokyoVisit.visit.id
      ]);
      // Stored values are untouched; only the ordering is by instant
      expect(timeline.map((item) => item.visit.visitedAt)).toEqual([
        "2026-10-01T11:00:00-02:00",
        "2026-10-01T12:00:00.000Z",
        "2026-10-01T19:00:00+09:00"
      ]);
    } finally {
      await env.cleanup();
    }
  });
});
