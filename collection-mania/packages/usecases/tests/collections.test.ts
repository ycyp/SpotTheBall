import { describe, expect, it } from "vitest";
import { isUuidV7 } from "@collection-mania/core";
import { buildThumbnailStorageKey } from "@collection-mania/media";
import {
  FIXED_NOW,
  SAMPLE_JPEG_BYTES,
  setupUseCasesEnv
} from "./helpers.js";

const UPDATED_NOW = "2026-11-27T01:00:00.000Z";
const SECOND_UPDATED_NOW = "2026-11-27T02:00:00.000Z";
const THIRD_UPDATED_NOW = "2026-11-27T03:00:00.000Z";
const FOURTH_UPDATED_NOW = "2026-11-27T04:00:00.000Z";
const DELETED_AT = "2026-11-27T05:00:00.000Z";
const MISSING_COLLECTION_ID = "01900000-0000-7000-8000-000000000001";
const MISSING_MEDIA_ID = "01900000-0000-7000-8000-000000000002";
const CATEGORY_ID = "01900000-0000-7000-8000-000000000010";

const SECOND_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x02
]);
const THIRD_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x03
]);

describe("CollectionUseCases & setCollectionCover", () => {
  it("retrieves a created collection via getCollection and lists multiple collections via listCollections", async () => {
    const env = await setupUseCasesEnv();
    try {
      const castles = await env.useCases.collections.createCollection({
        name: "日本百名城",
        description: "日本名城巡禮",
        collectionType: "curated",
        completionStatuses: ["visited"],
        visibility: "unlisted",
        now: FIXED_NOW
      });

      expect(isUuidV7(castles.id)).toBe(true);
      expect(castles).toEqual({
        id: castles.id,
        name: "日本百名城",
        description: "日本名城巡禮",
        collectionType: "curated",
        completionStatuses: ["visited"],
        visibility: "unlisted",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });
      expect(castles.deletedAt).toBeUndefined();

      const fetched = await env.useCases.collections.getCollection(castles.id);
      expect(fetched).toEqual(castles);

      const figures = await env.useCases.collections.createCollection({
        name: "模型公仔",
        collectionType: "inventory",
        now: FIXED_NOW
      });

      expect(isUuidV7(figures.id)).toBe(true);
      expect(figures).toEqual({
        id: figures.id,
        name: "模型公仔",
        collectionType: "inventory",
        completionStatuses: ["visited", "collected"],
        visibility: "private",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });

      const collections = await env.useCases.collections.listCollections();
      expect(collections).toHaveLength(2);
      expect(collections).toEqual(expect.arrayContaining([castles, figures]));
    } finally {
      await env.cleanup();
    }
  });

  it("updates only name via updateCollection while preserving other fields, createdAt, and setting updatedAt from injected now", async () => {
    const env = await setupUseCasesEnv();
    try {
      const created = await env.useCases.collections.createCollection({
        name: "日本百名城",
        description: "日本名城巡禮",
        collectionType: "curated",
        completionStatuses: ["visited", "collected"],
        visibility: "unlisted",
        now: FIXED_NOW
      });

      const updated = await env.useCases.collections.updateCollection(
        created.id,
        {
          name: "日本百名城（更新）",
          now: UPDATED_NOW
        }
      );

      expect(updated).toEqual({
        id: created.id,
        name: "日本百名城（更新）",
        description: "日本名城巡禮",
        collectionType: "curated",
        completionStatuses: ["visited", "collected"],
        visibility: "unlisted",
        createdAt: FIXED_NOW,
        updatedAt: UPDATED_NOW
      });

      const fetched = await env.useCases.collections.getCollection(created.id);
      expect(fetched).toEqual(updated);
    } finally {
      await env.cleanup();
    }
  });

  it("clears description, categoryId, and coverMediaId with null and overrides completionStatuses via updateCollection", async () => {
    const env = await setupUseCasesEnv();
    try {
      await env.repos.categories.create({
        id: CATEGORY_ID,
        name: "歷史建築",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });

      const created = await env.useCases.collections.createCollection({
        name: "古城清單",
        description: "初始說明",
        collectionType: "curated",
        categoryId: CATEGORY_ID,
        completionStatuses: ["visited", "collected"],
        visibility: "private",
        now: FIXED_NOW
      });

      const entry = await env.useCases.entries.createEntry({
        collectionId: created.id,
        title: "松江城",
        now: FIXED_NOW
      });
      const photo = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        {
          data: SAMPLE_JPEG_BYTES,
          mimeType: "image/jpeg",
          now: FIXED_NOW
        },
        { now: FIXED_NOW }
      );
      await env.useCases.media.setCollectionCover(created.id, photo.media.id, {
        now: UPDATED_NOW
      });

      // Precondition: description, categoryId and coverMediaId must hold values,
      // and completionStatuses its original value, before the patch; otherwise
      // the "cleared" / "overridden" assertions below would pass vacuously.
      const beforeClear = await env.useCases.collections.getCollection(created.id);
      expect(beforeClear?.description).toBe("初始說明");
      expect(beforeClear?.categoryId).toBe(CATEGORY_ID);
      expect(beforeClear?.coverMediaId).toBe(photo.media.id);
      expect(beforeClear?.completionStatuses).toEqual(["visited", "collected"]);

      const updated = await env.useCases.collections.updateCollection(
        created.id,
        {
          description: null,
          categoryId: null,
          coverMediaId: null,
          completionStatuses: ["visited"],
          now: SECOND_UPDATED_NOW
        }
      );

      expect(updated.name).toBe("古城清單");
      expect(updated.collectionType).toBe("curated");
      expect(updated.visibility).toBe("private");
      expect(updated.description).toBeUndefined();
      expect(updated.categoryId).toBeUndefined();
      expect(updated.coverMediaId).toBeUndefined();
      expect(updated.completionStatuses).toEqual(["visited"]);
      expect(updated.createdAt).toBe(FIXED_NOW);
      expect(updated.updatedAt).toBe(SECOND_UPDATED_NOW);

      const fetched = await env.useCases.collections.getCollection(created.id);
      expect(fetched).toBeDefined();
      expect(fetched?.description).toBeUndefined();
      expect(fetched?.categoryId).toBeUndefined();
      expect(fetched?.coverMediaId).toBeUndefined();
      expect(fetched?.completionStatuses).toEqual(["visited"]);
      expect(fetched?.createdAt).toBe(FIXED_NOW);
      expect(fetched?.updatedAt).toBe(SECOND_UPDATED_NOW);
    } finally {
      await env.cleanup();
    }
  });

  it("returns completion stats per collection in listCollectionsWithProgress", async () => {
    const env = await setupUseCasesEnv();
    try {
      const figures = await env.useCases.collections.createCollection({
        name: "模型公仔",
        collectionType: "inventory",
        now: FIXED_NOW
      });
      const fig1 = await env.useCases.entries.createEntry({
        collectionId: figures.id,
        title: "初號機",
        now: FIXED_NOW
      });
      await env.useCases.entries.createEntry({
        collectionId: figures.id,
        title: "貳號機",
        now: FIXED_NOW
      });
      await env.useCases.entries.setEntryStatus(
        fig1.id,
        "collected",
        UPDATED_NOW
      );

      const stadiums = await env.useCases.collections.createCollection({
        name: "職棒球場",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const stadium1 = await env.useCases.entries.createEntry({
        collectionId: stadiums.id,
        title: "東京巨蛋",
        now: FIXED_NOW
      });
      await env.useCases.visits.markVisitedManual(stadium1.id, {
        now: UPDATED_NOW
      });

      const progressList =
        await env.useCases.collections.listCollectionsWithProgress();
      expect(progressList).toHaveLength(2);

      const figuresProgress = progressList.find(
        (item) => item.collection.id === figures.id
      );
      const stadiumsProgress = progressList.find(
        (item) => item.collection.id === stadiums.id
      );

      expect(figuresProgress).toBeDefined();
      expect(figuresProgress?.stats).toEqual({
        totalActive: 2,
        excludedCount: 0,
        eligibleCount: 2,
        completedCount: 1,
        rate: 0.5,
        percentage: 50
      });

      expect(stadiumsProgress).toBeDefined();
      expect(stadiumsProgress?.stats).toEqual({
        totalActive: 1,
        excludedCount: 0,
        eligibleCount: 1,
        completedCount: 1,
        rate: 1,
        percentage: 100
      });

      // Verify manual visit derives visited without writing "visited" into Entry.status
      const stadiumDetail = await env.useCases.entries.getEntryDetail(
        stadium1.id
      );
      expect(stadiumDetail?.entry.status).toBe("not_visited");
      expect(stadiumDetail?.display.isVisited).toBe(true);
    } finally {
      await env.cleanup();
    }
  });

  it("excludes excluded and soft-deleted entries from denominator and returns null rate/percentage for empty collections", async () => {
    const env = await setupUseCasesEnv();
    try {
      const mixed = await env.useCases.collections.createCollection({
        name: "混合進度清單",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const empty = await env.useCases.collections.createCollection({
        name: "空白清單",
        collectionType: "custom",
        now: FIXED_NOW
      });

      await env.useCases.entries.createEntry({
        collectionId: mixed.id,
        title: "已收藏項目",
        status: "collected",
        now: FIXED_NOW
      });
      await env.useCases.entries.createEntry({
        collectionId: mixed.id,
        title: "尚未完成項目",
        status: "not_visited",
        now: FIXED_NOW
      });
      const excludedEntry = await env.useCases.entries.createEntry({
        collectionId: mixed.id,
        title: "排除項目",
        status: "excluded",
        now: FIXED_NOW
      });
      // Even with a Visit, an excluded entry stays out of both numerator and denominator
      await env.useCases.visits.markVisitedManual(excludedEntry.id, {
        now: UPDATED_NOW
      });

      const deletedEntry = await env.useCases.entries.createEntry({
        collectionId: mixed.id,
        title: "已軟刪項目",
        status: "collected",
        now: FIXED_NOW
      });
      await env.useCases.entries.deleteEntry(deletedEntry.id, {
        deletedAt: UPDATED_NOW
      });

      const progressList =
        await env.useCases.collections.listCollectionsWithProgress();
      expect(progressList).toHaveLength(2);

      const mixedProgress = progressList.find(
        (item) => item.collection.id === mixed.id
      );
      const emptyProgress = progressList.find(
        (item) => item.collection.id === empty.id
      );

      expect(mixedProgress?.stats).toEqual({
        totalActive: 3,
        excludedCount: 1,
        eligibleCount: 2,
        completedCount: 1,
        rate: 0.5,
        percentage: 50
      });

      expect(emptyProgress?.stats).toEqual({
        totalActive: 0,
        excludedCount: 0,
        eligibleCount: 0,
        completedCount: 0,
        rate: null,
        percentage: null
      });
    } finally {
      await env.cleanup();
    }
  });

  it("counts an entry at most once in listCollectionsWithProgress after multiple manual visits and combined collected status", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "多次造訪清單",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const entry1 = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "甲子園球場",
        now: FIXED_NOW
      });
      await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "名古屋巨蛋",
        now: FIXED_NOW
      });

      await env.useCases.visits.markVisitedManual(entry1.id, {
        now: UPDATED_NOW
      });
      await env.useCases.visits.markVisitedManual(entry1.id, {
        now: SECOND_UPDATED_NOW
      });

      const detail = await env.useCases.entries.getEntryDetail(entry1.id);
      expect(detail?.entry.status).toBe("not_visited");
      expect(detail?.display.isVisited).toBe(true);
      expect(detail?.display.visitCount).toBe(2);

      const afterTwoVisits =
        await env.useCases.collections.listCollectionsWithProgress();
      expect(afterTwoVisits).toHaveLength(1);
      expect(afterTwoVisits[0]?.stats).toEqual({
        totalActive: 2,
        excludedCount: 0,
        eligibleCount: 2,
        completedCount: 1,
        rate: 0.5,
        percentage: 50
      });

      // Adding status="collected" on top of existing Visits still counts +1
      await env.useCases.entries.setEntryStatus(
        entry1.id,
        "collected",
        THIRD_UPDATED_NOW
      );
      const afterCollected =
        await env.useCases.collections.listCollectionsWithProgress();
      expect(afterCollected[0]?.stats).toEqual({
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

  it("sets collection cover via setCollectionCover and reflects it in getCollection", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "封面測試清單",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "姬路城",
        now: FIXED_NOW
      });
      const photo = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        {
          data: SAMPLE_JPEG_BYTES,
          mimeType: "image/jpeg",
          now: FIXED_NOW
        },
        { now: FIXED_NOW }
      );

      const result = await env.useCases.media.setCollectionCover(
        collection.id,
        photo.media.id,
        { now: UPDATED_NOW }
      );

      expect(result.collection.coverMediaId).toBe(photo.media.id);
      expect(result.collection.createdAt).toBe(FIXED_NOW);
      expect(result.collection.updatedAt).toBe(UPDATED_NOW);
      expect(result.previousMediaResult).toBeUndefined();

      const fetched = await env.useCases.collections.getCollection(
        collection.id
      );
      expect(fetched?.coverMediaId).toBe(photo.media.id);
      expect(fetched?.updatedAt).toBe(UPDATED_NOW);
    } finally {
      await env.cleanup();
    }
  });

  it("clears cover when setCollectionCover receives null and deletes unreferenced previous cover only when requested", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "清除封面清單",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "松本城",
        now: FIXED_NOW
      });
      const photo = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        {
          data: SAMPLE_JPEG_BYTES,
          mimeType: "image/jpeg",
          now: FIXED_NOW
        },
        { now: FIXED_NOW }
      );

      await env.useCases.media.setCollectionCover(
        collection.id,
        photo.media.id,
        { now: UPDATED_NOW }
      );

      // Detach from entry so the collection cover becomes the sole reference
      const detached = await env.useCases.media.detachMediaFromEntry(
        photo.link.id,
        { deletedAt: SECOND_UPDATED_NOW }
      );
      expect(detached).toEqual({
        detached: true,
        mediaResult: { deleted: false, blobDeleted: false, remainingRefs: 1 }
      });

      // Clear cover without deletePreviousIfUnreferenced -> photo stays intact
      const clearedKeep = await env.useCases.media.setCollectionCover(
        collection.id,
        null,
        { now: THIRD_UPDATED_NOW }
      );
      expect(clearedKeep.collection.coverMediaId).toBeUndefined();
      expect(clearedKeep.previousMediaResult).toBeUndefined();
      expect(
        (await env.useCases.collections.getCollection(collection.id))
          ?.coverMediaId
      ).toBeUndefined();
      expect(await env.repos.media.getById(photo.media.id)).toBeDefined();
      expect(await env.blobStore.has(photo.media.storageKey)).toBe(true);

      // Re-assign cover, then clear with deletePreviousIfUnreferenced=true -> photo and blobs deleted
      await env.useCases.media.setCollectionCover(
        collection.id,
        photo.media.id,
        { now: THIRD_UPDATED_NOW }
      );
      const clearedDelete = await env.useCases.media.setCollectionCover(
        collection.id,
        null,
        { deletePreviousIfUnreferenced: true, now: FOURTH_UPDATED_NOW }
      );

      expect(clearedDelete.collection.coverMediaId).toBeUndefined();
      expect(clearedDelete.previousMediaResult).toEqual({
        deleted: true,
        blobDeleted: true,
        remainingRefs: 0
      });
      expect(await env.repos.media.getById(photo.media.id)).toBeUndefined();
      expect(await env.blobStore.has(photo.media.storageKey)).toBe(false);
      expect(
        await env.blobStore.has(buildThumbnailStorageKey(photo.media.storageKey))
      ).toBe(false);
    } finally {
      await env.cleanup();
    }
  });

  it("deletes unreferenced previous cover on replacement with deletePreviousIfUnreferenced=true and keeps entry-referenced previous cover", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "替換封面清單",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "犬山城",
        now: FIXED_NOW
      });

      const photoA = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        {
          data: SAMPLE_JPEG_BYTES,
          mimeType: "image/jpeg",
          now: FIXED_NOW
        },
        { now: FIXED_NOW }
      );
      await env.useCases.media.setCollectionCover(
        collection.id,
        photoA.media.id,
        { now: FIXED_NOW }
      );
      // Detach photoA from entry so only collection cover references it
      const detachA = await env.useCases.media.detachMediaFromEntry(
        photoA.link.id,
        { deletedAt: UPDATED_NOW }
      );
      expect(detachA.mediaResult?.remainingRefs).toBe(1);

      const photoB = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        {
          data: SECOND_JPEG_BYTES,
          mimeType: "image/jpeg",
          now: UPDATED_NOW
        },
        { now: UPDATED_NOW }
      );

      // Replace cover photoA -> photoB with deletePreviousIfUnreferenced=true => photoA deleted
      const replaceUnreferenced = await env.useCases.media.setCollectionCover(
        collection.id,
        photoB.media.id,
        { deletePreviousIfUnreferenced: true, now: SECOND_UPDATED_NOW }
      );

      expect(replaceUnreferenced.collection.coverMediaId).toBe(photoB.media.id);
      expect(replaceUnreferenced.previousMediaResult).toEqual({
        deleted: true,
        blobDeleted: true,
        remainingRefs: 0
      });
      expect(await env.repos.media.getById(photoA.media.id)).toBeUndefined();
      const tombstoneA = await env.repos.media.getById(photoA.media.id, {
        includeDeleted: true
      });
      expect(tombstoneA?.deletedAt).toBe(SECOND_UPDATED_NOW);
      expect(await env.blobStore.has(photoA.media.storageKey)).toBe(false);
      expect(
        await env.blobStore.has(
          buildThumbnailStorageKey(photoA.media.storageKey)
        )
      ).toBe(false);

      const photoC = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        {
          data: THIRD_JPEG_BYTES,
          mimeType: "image/jpeg",
          now: SECOND_UPDATED_NOW
        },
        { now: SECOND_UPDATED_NOW }
      );

      // Replace cover photoB (still linked to entry) -> photoC with deletePreviousIfUnreferenced=true => photoB kept
      const replaceReferenced = await env.useCases.media.setCollectionCover(
        collection.id,
        photoC.media.id,
        { deletePreviousIfUnreferenced: true, now: THIRD_UPDATED_NOW }
      );

      expect(replaceReferenced.collection.coverMediaId).toBe(photoC.media.id);
      expect(replaceReferenced.previousMediaResult).toEqual({
        deleted: false,
        blobDeleted: false,
        remainingRefs: 1
      });
      expect(await env.repos.media.getById(photoB.media.id)).toBeDefined();
      expect(await env.blobStore.has(photoB.media.storageKey)).toBe(true);
    } finally {
      await env.cleanup();
    }
  });

  it("keeps unreferenced previous cover when deletePreviousIfUnreferenced is omitted and does not delete when setting the same cover media", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "封面保留規則清單",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "彥根城",
        now: FIXED_NOW
      });

      const photoA = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        {
          data: SAMPLE_JPEG_BYTES,
          mimeType: "image/jpeg",
          now: FIXED_NOW
        },
        { now: FIXED_NOW }
      );
      await env.useCases.media.setCollectionCover(
        collection.id,
        photoA.media.id,
        { now: FIXED_NOW }
      );
      await env.useCases.media.detachMediaFromEntry(photoA.link.id, {
        deletedAt: UPDATED_NOW
      });

      const photoB = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        {
          data: SECOND_JPEG_BYTES,
          mimeType: "image/jpeg",
          now: UPDATED_NOW
        },
        { now: UPDATED_NOW }
      );

      // Omit deletePreviousIfUnreferenced -> unreferenced photoA stays intact
      const replacedWithoutDelete = await env.useCases.media.setCollectionCover(
        collection.id,
        photoB.media.id,
        { now: SECOND_UPDATED_NOW }
      );
      expect(replacedWithoutDelete.collection.coverMediaId).toBe(
        photoB.media.id
      );
      expect(replacedWithoutDelete.previousMediaResult).toBeUndefined();
      expect(await env.repos.media.getById(photoA.media.id)).toBeDefined();
      expect(await env.blobStore.has(photoA.media.storageKey)).toBe(true);

      // Detach photoB from entry so cover is its sole ref, then set cover to photoB again
      await env.useCases.media.detachMediaFromEntry(photoB.link.id, {
        deletedAt: THIRD_UPDATED_NOW
      });
      const sameCover = await env.useCases.media.setCollectionCover(
        collection.id,
        photoB.media.id,
        { deletePreviousIfUnreferenced: true, now: FOURTH_UPDATED_NOW }
      );

      expect(sameCover.collection.coverMediaId).toBe(photoB.media.id);
      expect(sameCover.previousMediaResult).toBeUndefined();
      expect(await env.repos.media.getById(photoB.media.id)).toBeDefined();
      expect(await env.blobStore.has(photoB.media.storageKey)).toBe(true);
    } finally {
      await env.cleanup();
    }
  });

  it("excludes soft-deleted collections from getCollection, listCollections, and listCollectionsWithProgress while retaining tombstones", async () => {
    const env = await setupUseCasesEnv();
    try {
      const target = await env.useCases.collections.createCollection({
        name: "待刪除清單",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const active = await env.useCases.collections.createCollection({
        name: "保留清單",
        collectionType: "custom",
        now: FIXED_NOW
      });

      const deleteResult = await env.useCases.collections.deleteCollection(
        target.id,
        { deletedAt: DELETED_AT }
      );
      expect(deleteResult.deleted).toBe(true);

      expect(
        await env.useCases.collections.getCollection(target.id)
      ).toBeUndefined();
      expect(await env.useCases.collections.listCollections()).toEqual([
        active
      ]);

      const progressList =
        await env.useCases.collections.listCollectionsWithProgress();
      expect(progressList).toHaveLength(1);
      expect(progressList[0]?.collection).toEqual(active);

      const tombstone = await env.repos.collections.getById(target.id, {
        includeDeleted: true
      });
      expect(tombstone).toBeDefined();
      expect(tombstone?.deletedAt).toBe(DELETED_AT);
      expect(tombstone?.updatedAt).toBe(DELETED_AT);
      expect(tombstone?.createdAt).toBe(FIXED_NOW);

      await expect(
        env.useCases.collections.updateCollection(target.id, {
          name: "嘗試更新已刪除清單",
          now: DELETED_AT
        })
      ).rejects.toThrow(`Collection not found: ${target.id}`);

      await expect(
        env.useCases.media.setCollectionCover(target.id, null, {
          now: DELETED_AT
        })
      ).rejects.toThrow(`Collection not found: ${target.id}`);
    } finally {
      await env.cleanup();
    }
  });

  it("returns undefined from getCollection and throws Collection not found from updateCollection for a non-existent id", async () => {
    const env = await setupUseCasesEnv();
    try {
      expect(
        await env.useCases.collections.getCollection(MISSING_COLLECTION_ID)
      ).toBeUndefined();

      await expect(
        env.useCases.collections.updateCollection(MISSING_COLLECTION_ID, {
          name: "不存在的清單",
          now: UPDATED_NOW
        })
      ).rejects.toThrow(`Collection not found: ${MISSING_COLLECTION_ID}`);
    } finally {
      await env.cleanup();
    }
  });

  it("throws Collection not found or Media not found from setCollectionCover without altering existing coverMediaId", async () => {
    const env = await setupUseCasesEnv();
    try {
      await expect(
        env.useCases.media.setCollectionCover(MISSING_COLLECTION_ID, null, {
          now: UPDATED_NOW
        })
      ).rejects.toThrow(`Collection not found: ${MISSING_COLLECTION_ID}`);

      const withCover = await env.useCases.collections.createCollection({
        name: "已有封面的清單",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: withCover.id,
        title: "熊本城",
        now: FIXED_NOW
      });
      const photo = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        {
          data: SAMPLE_JPEG_BYTES,
          mimeType: "image/jpeg",
          now: FIXED_NOW
        },
        { now: FIXED_NOW }
      );
      await env.useCases.media.setCollectionCover(
        withCover.id,
        photo.media.id,
        { now: UPDATED_NOW }
      );

      await expect(
        env.useCases.media.setCollectionCover(withCover.id, MISSING_MEDIA_ID, {
          now: SECOND_UPDATED_NOW
        })
      ).rejects.toThrow(`Media not found: ${MISSING_MEDIA_ID}`);

      const afterFailedWithCover =
        await env.useCases.collections.getCollection(withCover.id);
      expect(afterFailedWithCover?.coverMediaId).toBe(photo.media.id);
      expect(afterFailedWithCover?.updatedAt).toBe(UPDATED_NOW);

      const withoutCover = await env.useCases.collections.createCollection({
        name: "無封面的清單",
        collectionType: "custom",
        now: FIXED_NOW
      });

      await expect(
        env.useCases.media.setCollectionCover(
          withoutCover.id,
          MISSING_MEDIA_ID,
          { now: SECOND_UPDATED_NOW }
        )
      ).rejects.toThrow(`Media not found: ${MISSING_MEDIA_ID}`);

      const afterFailedWithoutCover =
        await env.useCases.collections.getCollection(withoutCover.id);
      expect(afterFailedWithoutCover?.coverMediaId).toBeUndefined();
      expect(afterFailedWithoutCover?.updatedAt).toBe(FIXED_NOW);
    } finally {
      await env.cleanup();
    }
  });
});
