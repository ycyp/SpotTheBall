import { describe, expect, it } from "vitest";
import {
  FIXED_NOW,
  createTestRepos,
  makeCollection,
  makeEntry,
  makeEntryMedia,
  makeMedia,
  makeVisit,
  makeVisitMedia
} from "./helpers.js";

describe("Media reference counting & safe soft-deletion (DATABASE_SCHEMA.md §6)", () => {
  it("keeps shared Media alive when one of two Entries is soft-deleted (Acceptance #5)", async () => {
    const repos = await createTestRepos();
    const collection = await repos.collections.create(makeCollection());
    const entryA = await repos.entries.create(
      makeEntry(collection.id, { title: "東京巨蛋（清單A）" })
    );
    const entryB = await repos.entries.create(
      makeEntry(collection.id, { title: "東京巨蛋（清單B）" })
    );
    const sharedPhoto = await repos.media.create(makeMedia());

    await repos.entryMedia.link(makeEntryMedia(entryA.id, sharedPhoto.id));
    await repos.entryMedia.link(makeEntryMedia(entryB.id, sharedPhoto.id));

    expect(await repos.entryMedia.countRefs(sharedPhoto.id)).toBe(2);

    // Soft-delete entryA and its entryMedia links
    await repos.runTransaction(async () => {
      await repos.entryMedia.softDeleteByEntry(entryA.id, FIXED_NOW);
      await repos.entries.softDelete(entryA.id, FIXED_NOW);
    });

    expect(await repos.entryMedia.countRefs(sharedPhoto.id)).toBe(1);

    // Attempting safe delete must refuse while entryB still references the photo
    const firstAttempt = await repos.media.softDeleteIfUnreferenced(
      sharedPhoto.id
    );
    expect(firstAttempt).toEqual({ deleted: false, remainingRefs: 1 });
    expect(await repos.media.getById(sharedPhoto.id)).toBeDefined();

    // After entryB's link is also soft-deleted, media can be safely soft-deleted
    await repos.entryMedia.softDeleteByEntry(entryB.id, FIXED_NOW);
    const secondAttempt = await repos.media.softDeleteIfUnreferenced(
      sharedPhoto.id
    );
    expect(secondAttempt).toEqual({ deleted: true, remainingRefs: 0 });
    expect(await repos.media.getById(sharedPhoto.id)).toBeUndefined();

    await repos.close();
  });

  it("counts active visit_media and collections.cover_media_id references alongside entry_media", async () => {
    const repos = await createTestRepos();
    const photo = await repos.media.create(makeMedia());
    const collection = await repos.collections.create(
      makeCollection({ coverMediaId: photo.id })
    );
    const entry = await repos.entries.create(makeEntry(collection.id));
    const visit = await repos.visits.create(makeVisit(entry.id));

    await repos.entryMedia.link(makeEntryMedia(entry.id, photo.id));
    await repos.visitMedia.link(makeVisitMedia(visit.id, photo.id));

    expect(await repos.media.countActiveRefs(photo.id)).toEqual({
      total: 3,
      entryMedia: 1,
      visitMedia: 1,
      collectionCovers: 1
    });
    expect(await repos.entryMedia.countRefs(photo.id)).toBe(3);

    // Removing entryMedia still leaves visitMedia + collection cover
    await repos.entryMedia.softDeleteByEntry(entry.id);
    expect(await repos.media.softDeleteIfUnreferenced(photo.id)).toEqual({
      deleted: false,
      remainingRefs: 2
    });

    // Removing visitMedia still leaves collection cover
    await repos.visitMedia.softDeleteByVisit(visit.id);
    expect(await repos.media.softDeleteIfUnreferenced(photo.id)).toEqual({
      deleted: false,
      remainingRefs: 1
    });

    // Clearing collection cover drops refs to 0 and allows soft-delete
    await repos.collections.update({
      ...collection,
      coverMediaId: undefined,
      updatedAt: "2026-11-27T01:00:00.000Z"
    });
    expect(await repos.media.softDeleteIfUnreferenced(photo.id)).toEqual({
      deleted: true,
      remainingRefs: 0
    });

    await repos.close();
  });

  it("enforces unique media.storageKey", async () => {
    const repos = await createTestRepos();
    const first = makeMedia({ storageKey: "shared-key.jpg" });
    const duplicate = makeMedia({ storageKey: "shared-key.jpg" });

    await repos.media.create(first);
    await expect(repos.media.create(duplicate)).rejects.toThrow(/storageKey/i);

    await repos.close();
  });
});
