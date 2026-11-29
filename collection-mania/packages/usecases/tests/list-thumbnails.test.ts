import { describe, expect, it, vi } from "vitest";
import { buildThumbnailStorageKey, toUint8Array } from "@collection-mania/media";
import { FIXED_NOW, SAMPLE_JPEG_BYTES, setupUseCasesEnv } from "./helpers.js";

const SECOND_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02, 0x03, 0x04
]);

describe("Phase 3 List Thumbnails usecases (previewMediaId & media.getThumbnailBlob)", () => {
  it("listEntriesWithDisplay selects previewMediaId by cover priority, else lowest sortOrder, and omits when no photos", async () => {
    const env = await setupUseCasesEnv();
    try {
      const col = await env.useCases.collections.createCollection({
        name: "縮圖預覽清單",
        collectionType: "custom",
        now: FIXED_NOW
      });

      const entryWithCover = await env.useCases.entries.createEntry({
        collectionId: col.id,
        title: "有封面照片項目",
        now: FIXED_NOW
      });
      const entryNoCover = await env.useCases.entries.createEntry({
        collectionId: col.id,
        title: "無封面照片項目",
        now: FIXED_NOW
      });
      const entryNoPhoto = await env.useCases.entries.createEntry({
        collectionId: col.id,
        title: "無照片項目",
        now: FIXED_NOW
      });

      // Entry 1: first photo sortOrder=0 (isCover=false), second photo sortOrder=1 (isCover=true) -> picks cover
      const nonCover = await env.useCases.media.attachPhotoToEntry(
        entryWithCover.id,
        { data: SAMPLE_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { sortOrder: 0, isCover: false, now: FIXED_NOW }
      );
      const cover = await env.useCases.media.attachPhotoToEntry(
        entryWithCover.id,
        { data: SECOND_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { sortOrder: 1, isCover: true, now: FIXED_NOW }
      );

      // Entry 2: no cover; attach sortOrder=5 first, then sortOrder=1 -> picks sortOrder=1
      await env.useCases.media.attachPhotoToEntry(
        entryNoCover.id,
        { data: SAMPLE_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { sortOrder: 5, isCover: false, now: FIXED_NOW }
      );
      const lowestSortPhoto = await env.useCases.media.attachPhotoToEntry(
        entryNoCover.id,
        { data: SECOND_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { sortOrder: 1, isCover: false, now: FIXED_NOW }
      );

      const list = await env.useCases.entries.listEntriesWithDisplay(col.id);
      const byId = new Map(list.map((item) => [item.entry.id, item]));

      expect(byId.get(entryWithCover.id)?.previewMediaId).toBe(cover.media.id);
      expect(byId.get(entryNoCover.id)?.previewMediaId).toBe(
        lowestSortPhoto.media.id
      );

      const noPhotoItem = byId.get(entryNoPhoto.id)!;
      expect(noPhotoItem.previewMediaId).toBeUndefined();
      expect("previewMediaId" in noPhotoItem).toBe(false);

      // Detaching soft-deleted cover falls back to remaining active photo
      await env.useCases.media.detachMediaFromEntry(cover.link.id, {
        deletedAt: "2026-11-27T01:00:00.000Z"
      });
      const afterDetachCover = await env.useCases.entries.listEntriesWithDisplay(
        col.id
      );
      const updatedWithCover = afterDetachCover.find(
        (item) => item.entry.id === entryWithCover.id
      )!;
      expect(updatedWithCover.previewMediaId).toBe(nonCover.media.id);

      // Detaching last photo omits previewMediaId cleanly
      await env.useCases.media.detachMediaFromEntry(nonCover.link.id, {
        deletedAt: "2026-11-27T02:00:00.000Z"
      });
      const afterDetachAll = await env.useCases.entries.listEntriesWithDisplay(
        col.id
      );
      const nowEmpty = afterDetachAll.find(
        (item) => item.entry.id === entryWithCover.id
      )!;
      expect(nowEmpty.previewMediaId).toBeUndefined();
      expect("previewMediaId" in nowEmpty).toBe(false);
    } finally {
      await env.cleanup();
    }
  });

  it("media.getThumbnailBlob thinly delegates to MediaService.getThumbnailBlob and respects original authority", async () => {
    const env = await setupUseCasesEnv();
    try {
      const col = await env.useCases.collections.createCollection({
        name: "縮圖代理測試",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: col.id,
        title: "測試項",
        now: FIXED_NOW
      });
      const attached = await env.useCases.media.attachPhotoToEntry(
        entry.id,
        { data: SAMPLE_JPEG_BYTES, mimeType: "image/jpeg", now: FIXED_NOW },
        { now: FIXED_NOW }
      );

      const spy = vi.spyOn(env.mediaService, "getThumbnailBlob");
      const result = await env.useCases.media.getThumbnailBlob(
        attached.media.id
      );

      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith(attached.media.id, undefined);
      expect(result).toBeDefined();
      expect(result?.thumbnailKey).toBe(
        buildThumbnailStorageKey(attached.media.storageKey)
      );
      expect((await toUint8Array(result!.blob)).byteLength).toBeGreaterThan(0);

      // If authoritative original is removed, getThumbnailBlob returns undefined (never serves orphan thumb)
      await env.blobStore.delete(attached.media.storageKey);
      expect(
        await env.useCases.media.getThumbnailBlob(attached.media.id)
      ).toBeUndefined();
    } finally {
      await env.cleanup();
    }
  });
});
