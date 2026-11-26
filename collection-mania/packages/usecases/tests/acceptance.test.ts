import { describe, expect, it } from "vitest";
import { toUint8Array } from "@collection-mania/media";
import {
  FIXED_NOW,
  SAMPLE_JPEG_BYTES,
  setupUseCasesEnv
} from "./helpers.js";

describe("Phase 1 Acceptance Integration Tests (AGENTS.md #1–#5)", () => {
  it("Acceptance #1: creates collection, entry, place, manual visit, and photos completely offline", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "日本職棒球場",
        collectionType: "curated",
        now: FIXED_NOW
      });

      const place = await env.useCases.places.createPlace({
        name: "東京巨蛋",
        countryCode: "JP",
        latitude: 35.7056,
        longitude: 139.7519,
        now: FIXED_NOW
      });

      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        placeId: place.id,
        title: "東京巨蛋",
        checkinRadiusMeters: 300,
        now: FIXED_NOW
      });

      const visitResult = await env.useCases.visits.markVisitedManual(entry.id, {
        visitedAt: "2026-08-15T09:00:00.000Z",
        timezone: "Asia/Tokyo",
        notes: "巨人 vs 阪神",
        rating: 5,
        now: FIXED_NOW
      });

      const entryPhoto = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        {
          data: SAMPLE_JPEG_BYTES,
          mimeType: "image/jpeg",
          now: FIXED_NOW
        },
        { isCover: true, now: FIXED_NOW }
      );

      const visitPhoto = await env.useCases.media.attachPhotoToVisit(
        visitResult.visit.id,
        {
          data: new Uint8Array([0xff, 0xd8, 1, 2, 3, 4]),
          mimeType: "image/jpeg",
          now: FIXED_NOW
        },
        { now: FIXED_NOW }
      );

      const detail = await env.useCases.entries.getEntryDetail(entry.id);
      expect(detail).toBeDefined();
      expect(detail?.entry.status).toBe("not_visited");
      expect(detail?.place?.id).toBe(place.id);
      expect(detail?.effectiveCheckinRadiusMeters).toBe(300);
      expect(detail?.visits).toHaveLength(1);
      expect(detail?.display.isVisited).toBe(true);
      expect(detail?.display.visitCount).toBe(1);
      expect(detail?.media).toHaveLength(1);
      expect(detail?.media[0]?.media.storageKey).toBe(
        `${entryPhoto.media.id}.jpg`
      );
      expect(detail?.visitMediaByVisitId[visitResult.visit.id]).toHaveLength(1);
      expect(
        detail?.visitMediaByVisitId[visitResult.visit.id]?.[0]?.media.id
      ).toBe(visitPhoto.media.id);

      const blobLookup = await env.useCases.media.getPhotoBlob(
        entryPhoto.media.id
      );
      expect(blobLookup).toBeDefined();
      expect(Array.from(await toUint8Array(blobLookup!.blob))).toEqual(
        Array.from(SAMPLE_JPEG_BYTES)
      );

      const keys = new Set(await env.blobStore.listKeys());
      const integrity = await env.repos.checkIntegrity({
        availableStorageKeys: keys
      });
      expect(integrity.ok).toBe(true);
      expect(integrity.derivedVisitedByEntryId[entry.id]).toBe(true);
    } finally {
      await env.cleanup();
    }
  });

  it("Acceptance #2: visiting the same entry twice increments completion numerator by +1 only", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "日本百名城",
        collectionType: "curated",
        now: FIXED_NOW
      });

      const matsue = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "松江城",
        now: FIXED_NOW
      });
      await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "姬路城",
        now: FIXED_NOW
      });

      const first = await env.useCases.visits.markVisitedManual(matsue.id, {
        visitedAt: "2026-04-01T02:00:00.000Z",
        now: FIXED_NOW
      });
      const second = await env.useCases.visits.markVisitedManual(matsue.id, {
        visitedAt: "2026-10-01T02:00:00.000Z",
        now: FIXED_NOW
      });

      expect(first.entry.status).toBe("not_visited");
      expect(second.entry.status).toBe("not_visited");
      expect(second.display.isVisited).toBe(true);
      expect(second.display.visitCount).toBe(2);

      const progress = await env.useCases.collections.getCollectionProgress(
        collection.id
      );
      expect(progress?.stats).toEqual({
        totalActive: 2,
        excludedCount: 0,
        eligibleCount: 2,
        completedCount: 1,
        rate: 0.5,
        percentage: 50
      });
    } finally {
      await env.cleanup();
    }
  });

  it("Acceptance #3: collected + active Visit displays BOTH collected and visited simultaneously", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "御城印與名城",
        collectionType: "curated",
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "松本城",
        status: "collected",
        now: FIXED_NOW
      });
      await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "犬山城",
        status: "not_visited",
        now: FIXED_NOW
      });

      const visitRes = await env.useCases.visits.markVisitedManual(entry.id, {
        visitedAt: "2026-05-03T03:00:00.000Z",
        now: FIXED_NOW
      });

      expect(visitRes.entry.status).toBe("collected");
      expect(visitRes.display.isCollected).toBe(true);
      expect(visitRes.display.isVisited).toBe(true);
      expect(visitRes.display.visitCount).toBe(1);
      expect(visitRes.display.badges).toEqual(["collected", "visited"]);

      const detail = await env.useCases.entries.getEntryDetail(entry.id);
      expect(detail?.entry.status).toBe("collected");
      expect(detail?.display.badges).toEqual(["collected", "visited"]);

      const list = await env.useCases.entries.listEntriesWithDisplay(
        collection.id
      );
      const listed = list.find((item) => item.entry.id === entry.id);
      expect(listed?.display.badges).toEqual(["collected", "visited"]);

      // Both collected + visited on same entry still counts as +1 in completion
      const progress = await env.useCases.collections.getCollectionProgress(
        collection.id
      );
      expect(progress?.stats.completedCount).toBe(1);
      expect(progress?.stats.eligibleCount).toBe(2);
    } finally {
      await env.cleanup();
    }
  });

  it("Acceptance #4: deleting the last Visit restores original status and keeps collected intact", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "綜合收藏",
        collectionType: "custom",
        now: FIXED_NOW
      });

      const collectedEntry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "限定球衣＋球場",
        status: "collected",
        now: FIXED_NOW
      });
      const plannedEntry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "計畫造訪的球場",
        status: "planned",
        now: FIXED_NOW
      });

      const vCollected1 = await env.useCases.visits.markVisitedManual(
        collectedEntry.id,
        { now: FIXED_NOW }
      );
      const vCollected2 = await env.useCases.visits.markVisitedManual(
        collectedEntry.id,
        { now: FIXED_NOW }
      );
      const vPlanned = await env.useCases.visits.markVisitedManual(
        plannedEntry.id,
        { now: FIXED_NOW }
      );

      // Delete first of two visits on collectedEntry -> still visited + collected
      const afterFirst = await env.useCases.visits.deleteVisit(
        vCollected1.visit.id,
        { deletedAt: "2026-11-27T01:00:00.000Z" }
      );
      expect(afterFirst.deleted).toBe(true);
      expect(afterFirst.entry?.status).toBe("collected");
      expect(afterFirst.display?.isVisited).toBe(true);
      expect(afterFirst.display?.visitCount).toBe(1);
      expect(afterFirst.display?.badges).toEqual(["collected", "visited"]);

      // Delete last visit on collectedEntry -> isVisited=false, collected STILL preserved
      const afterLastCollected = await env.useCases.visits.deleteVisit(
        vCollected2.visit.id,
        { deletedAt: "2026-11-27T02:00:00.000Z" }
      );
      expect(afterLastCollected.deleted).toBe(true);
      expect(afterLastCollected.entry?.status).toBe("collected");
      expect(afterLastCollected.display?.isVisited).toBe(false);
      expect(afterLastCollected.display?.isCollected).toBe(true);
      expect(afterLastCollected.display?.badges).toEqual(["collected"]);

      // Delete last visit on plannedEntry -> returns to planned, completion drops from 2/2 to 1/2
      const afterLastPlanned = await env.useCases.visits.deleteVisit(
        vPlanned.visit.id,
        { deletedAt: "2026-11-27T03:00:00.000Z" }
      );
      expect(afterLastPlanned.entry?.status).toBe("planned");
      expect(afterLastPlanned.display?.isVisited).toBe(false);
      expect(afterLastPlanned.display?.badges).toEqual(["planned"]);

      const progress = await env.useCases.collections.getCollectionProgress(
        collection.id
      );
      expect(progress?.stats.completedCount).toBe(1); // collectedEntry still counts
      expect(progress?.stats.eligibleCount).toBe(2);
    } finally {
      await env.cleanup();
    }
  });

  it("Acceptance #5: two Entries sharing one photo keep the photo & blob alive when one Entry is deleted", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "球場巡禮",
        collectionType: "custom",
        now: FIXED_NOW
      });

      const entryA = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "甲子園（春）",
        now: FIXED_NOW
      });
      const entryB = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "甲子園（夏）",
        now: FIXED_NOW
      });

      const { media } = await env.useCases.media.attachPhotoToEntry(entryA.id, {
        data: SAMPLE_JPEG_BYTES,
        mimeType: "image/jpeg",
        now: FIXED_NOW
      });
      await env.useCases.media.linkExistingMediaToEntry(entryB.id, media.id, {
        now: FIXED_NOW
      });

      // Delete entryA -> photo and blob MUST remain because entryB still references it
      const deleteA = await env.useCases.entries.deleteEntry(entryA.id, {
        deletedAt: "2026-11-27T01:00:00.000Z"
      });
      expect(deleteA.deleted).toBe(true);
      expect(deleteA.mediaResults[media.id]).toEqual({
        deleted: false,
        blobDeleted: false,
        remainingRefs: 1
      });
      expect(await env.repos.media.getById(media.id)).toBeDefined();
      expect(await env.blobStore.has(media.storageKey)).toBe(true);

      const stillReadable = await env.useCases.media.getPhotoBlob(media.id);
      expect(stillReadable).toBeDefined();
      expect(Array.from(await toUint8Array(stillReadable!.blob))).toEqual(
        Array.from(SAMPLE_JPEG_BYTES)
      );

      // Delete entryB -> now 0 refs -> media row soft-deleted AND blob purged
      const deleteB = await env.useCases.entries.deleteEntry(entryB.id, {
        deletedAt: "2026-11-27T02:00:00.000Z"
      });
      expect(deleteB.deleted).toBe(true);
      expect(deleteB.mediaResults[media.id]).toEqual({
        deleted: true,
        blobDeleted: true,
        remainingRefs: 0
      });
      expect(await env.repos.media.getById(media.id)).toBeUndefined();
      expect(await env.blobStore.has(media.storageKey)).toBe(false);
    } finally {
      await env.cleanup();
    }
  });
});
