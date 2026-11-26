import { describe, expect, it } from "vitest";
import type { EntryStatus } from "@collection-mania/core";
import {
  FIXED_NOW,
  SAMPLE_JPEG_BYTES,
  setupUseCasesEnv
} from "./helpers.js";

describe("UseCases domain constraints, CRUD, filters, and safe deletion", () => {
  it("forbids setting EntryStatus to 'visited' across create, update, and setEntryStatus", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "測試清單",
        collectionType: "custom",
        now: FIXED_NOW
      });

      const forbiddenStatus = "visited" as unknown as EntryStatus;

      await expect(
        env.useCases.entries.createEntry({
          collectionId: collection.id,
          title: "非法狀態",
          status: forbiddenStatus
        })
      ).rejects.toThrow();

      const validEntry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "合法項目",
        now: FIXED_NOW
      });

      await expect(
        env.useCases.entries.updateEntry(validEntry.id, {
          status: forbiddenStatus
        })
      ).rejects.toThrow();

      await expect(
        env.useCases.entries.setEntryStatus(validEntry.id, forbiddenStatus)
      ).rejects.toThrow();
    } finally {
      await env.cleanup();
    }
  });

  it("keeps excluded untouched when visited, excludes it from completion, and preserves visit history", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "三名園",
        collectionType: "curated",
        now: FIXED_NOW
      });

      const e1 = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "兼六園",
        status: "not_visited",
        now: FIXED_NOW
      });
      const excluded = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "暫時排除",
        status: "excluded",
        now: FIXED_NOW
      });

      const visitRes = await env.useCases.visits.markVisitedManual(excluded.id, {
        notes: "曾路過",
        now: FIXED_NOW
      });
      expect(visitRes.entry.status).toBe("excluded");
      expect(visitRes.display.badges).toEqual(["excluded"]);
      expect(visitRes.display.isVisited).toBe(true);
      expect(visitRes.display.visitCount).toBe(1);

      const progress = await env.useCases.collections.getCollectionProgress(
        collection.id
      );
      expect(progress?.stats).toEqual({
        totalActive: 2,
        excludedCount: 1,
        eligibleCount: 1,
        completedCount: 0,
        rate: 0,
        percentage: 0
      });

      // Visiting e1 brings eligible completion to 1/1 = 100%
      await env.useCases.visits.markVisitedManual(e1.id, { now: FIXED_NOW });
      const after = await env.useCases.collections.getCollectionProgress(
        collection.id
      );
      expect(after?.stats.completedCount).toBe(1);
      expect(after?.stats.eligibleCount).toBe(1);
      expect(after?.stats.rate).toBe(1);
    } finally {
      await env.cleanup();
    }
  });

  it("resolves check-in radius from Entry (default 200m) even when two Entries share one Place", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "場館與景點",
        collectionType: "custom",
        now: FIXED_NOW
      });

      const sharedPlace = await env.useCases.places.createPlace({
        name: "大阪城公園",
        countryCode: "JP",
        latitude: 34.6873,
        longitude: 135.5262,
        now: FIXED_NOW
      });

      const wideEntry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        placeId: sharedPlace.id,
        title: "大阪城（全區）",
        checkinRadiusMeters: 500,
        now: FIXED_NOW
      });
      const defaultEntry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        placeId: sharedPlace.id,
        title: "大阪城天守閣",
        now: FIXED_NOW
      });

      const wideDetail = await env.useCases.entries.getEntryDetail(wideEntry.id);
      const defaultDetail = await env.useCases.entries.getEntryDetail(
        defaultEntry.id
      );

      expect(wideDetail?.effectiveCheckinRadiusMeters).toBe(500);
      expect(defaultDetail?.effectiveCheckinRadiusMeters).toBe(200);
    } finally {
      await env.cleanup();
    }
  });

  it("tracks isUserModified and userModifiedFields when editing a template-derived entry", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "日本職棒球場",
        collectionType: "curated",
        templateId: "npb-stadiums",
        templateVersion: "0.1.0",
        now: FIXED_NOW
      });

      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "東京ドーム",
        templateId: "npb-stadiums",
        templateEntryId: "tokyo-dome",
        templateVersion: "0.1.0",
        now: FIXED_NOW
      });
      expect(entry.isUserModified).toBe(false);

      const updated = await env.useCases.entries.updateEntry(entry.id, {
        title: "東京巨蛋（自訂名稱）",
        checkinRadiusMeters: 350,
        now: "2026-11-27T01:00:00.000Z"
      });

      expect(updated.isUserModified).toBe(true);
      expect(updated.userModifiedFields).toEqual([
        "title",
        "checkinRadiusMeters"
      ]);
      expect(updated.userModifiedAt).toBe("2026-11-27T01:00:00.000Z");
    } finally {
      await env.cleanup();
    }
  });

  it("supports filtering entries by status, isVisited, and search query", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "測試篩選",
        collectionType: "custom",
        now: FIXED_NOW
      });

      const e1 = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "松江城",
        status: "collected",
        now: FIXED_NOW
      });
      await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "姬路城",
        status: "planned",
        now: FIXED_NOW
      });
      await env.useCases.visits.markVisitedManual(e1.id, { now: FIXED_NOW });

      expect(
        await env.useCases.entries.listEntriesWithDisplay(collection.id, {
          isVisited: true
        })
      ).toHaveLength(1);

      expect(
        await env.useCases.entries.listEntriesWithDisplay(collection.id, {
          status: "planned"
        })
      ).toHaveLength(1);

      expect(
        await env.useCases.entries.listEntriesWithDisplay(collection.id, {
          search: "姬路"
        })
      ).toHaveLength(1);
    } finally {
      await env.cleanup();
    }
  });

  it("supports deleteCollection with keepMedia=true vs cascade safe cleanup without deleting cross-collection shared photos", async () => {
    const env = await setupUseCasesEnv();
    try {
      const col1 = await env.useCases.collections.createCollection({
        name: "清單 1",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const col2 = await env.useCases.collections.createCollection({
        name: "清單 2",
        collectionType: "custom",
        now: FIXED_NOW
      });

      const entry1 = await env.useCases.entries.createEntry({
        collectionId: col1.id,
        title: "項目 1",
        now: FIXED_NOW
      });
      const entry2 = await env.useCases.entries.createEntry({
        collectionId: col2.id,
        title: "項目 2",
        now: FIXED_NOW
      });

      const shared = await env.useCases.media.attachPhotoToEntry(entry1.id, {
        data: SAMPLE_JPEG_BYTES,
        mimeType: "image/jpeg",
        now: FIXED_NOW
      });
      await env.useCases.media.linkExistingMediaToEntry(
        entry2.id,
        shared.media.id,
        { now: FIXED_NOW }
      );

      const exclusive = await env.useCases.media.attachPhotoToEntry(entry1.id, {
        data: new Uint8Array([0xff, 0xd8, 9, 9]),
        mimeType: "image/jpeg",
        now: FIXED_NOW
      });

      // Delete col1 with keepMedia=false -> exclusive photo purged, shared photo kept!
      const res1 = await env.useCases.collections.deleteCollection(col1.id, {
        keepMedia: false,
        deletedAt: "2026-11-27T01:00:00.000Z"
      });
      expect(res1.deleted).toBe(true);
      expect(res1.softDeletedEntryCount).toBe(1);
      expect(res1.mediaResults[exclusive.media.id]).toEqual({
        deleted: true,
        blobDeleted: true,
        remainingRefs: 0
      });
      expect(res1.mediaResults[shared.media.id]).toEqual({
        deleted: false,
        blobDeleted: false,
        remainingRefs: 1
      });
      expect(await env.blobStore.has(exclusive.media.storageKey)).toBe(false);
      expect(await env.blobStore.has(shared.media.storageKey)).toBe(true);

      // Delete col2 with keepMedia=true -> shared photo stays intact even at 0 refs
      const res2 = await env.useCases.collections.deleteCollection(col2.id, {
        keepMedia: true,
        deletedAt: "2026-11-27T02:00:00.000Z"
      });
      expect(res2.deleted).toBe(true);
      expect(res2.mediaResults).toEqual({});
      expect(await env.repos.media.getById(shared.media.id)).toBeDefined();
      expect(await env.blobStore.has(shared.media.storageKey)).toBe(true);
    } finally {
      await env.cleanup();
    }
  });

  it("rejects video uploads via attachPhotoToEntry without leaving orphan blobs or links", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "相簿測試",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "測試項目",
        now: FIXED_NOW
      });

      await expect(
        env.useCases.media.attachPhotoToEntry(entry.id, {
          data: new Uint8Array([0, 0, 0, 1]),
          mimeType: "video/mp4",
          kind: "video"
        })
      ).rejects.toThrow(/photo/i);

      expect(await env.blobStore.listKeys()).toEqual([]);
      expect(await env.repos.entryMedia.listByEntry(entry.id)).toEqual([]);
    } finally {
      await env.cleanup();
    }
  });
});
