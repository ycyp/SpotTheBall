import { describe, expect, it } from "vitest";
import { createId, type CollectionEntry } from "@collection-mania/core";
import { validateDatabaseSnapshot } from "../src/index.js";
import {
  FIXED_NOW,
  createTestRepos,
  makeCollection,
  makeEntry,
  makeEntryMedia,
  makeMedia,
  makePlace,
  makeVisit
} from "./helpers.js";

describe("Snapshot export/restore & integrity checks (DATABASE_SCHEMA.md §8)", () => {
  it("exports and replaces full database snapshot atomically with derived visited reconciliation", async () => {
    const source = await createTestRepos();
    const collection = await source.collections.create(makeCollection());
    const place = await source.places.create(makePlace());
    const entry = await source.entries.create(
      makeEntry(collection.id, {
        placeId: place.id,
        status: "collected",
        checkinRadiusMeters: 300
      })
    );
    const visit = await source.visits.create(makeVisit(entry.id));
    const photo = await source.media.create(makeMedia());
    await source.entryMedia.link(makeEntryMedia(entry.id, photo.id));

    const snapshot = await source.exportSnapshot({ includeDeleted: true });
    const report = await source.checkIntegrity({
      availableStorageKeys: new Set([photo.storageKey])
    });
    expect(report.ok).toBe(true);
    expect(report.issues).toEqual([]);
    expect(report.derivedVisitedByEntryId[entry.id]).toBe(true);

    // Restore into a completely fresh Dexie instance (simulating .collectbox full restore)
    const target = await createTestRepos();
    await target.replaceAllData(snapshot);

    const restoredEntry = await target.entries.getById(entry.id);
    expect(restoredEntry?.status).toBe("collected");
    expect(restoredEntry?.checkinRadiusMeters).toBe(300);
    expect(await target.visits.getById(visit.id)).toEqual(visit);
    expect(await target.media.getByStorageKey(photo.storageKey)).toEqual(photo);
    expect(await target.visits.isEntryVisited(entry.id)).toBe(true);

    const targetReport = await target.checkIntegrity({
      availableStorageKeys: new Set([photo.storageKey])
    });
    expect(targetReport.ok).toBe(true);
    expect(targetReport.derivedVisitedByEntryId[entry.id]).toBe(true);

    await source.close();
    await target.close();
  });

  it("detects invalid status, broken FKs, active link to deleted media, missing blobs, and bad appSettings", async () => {
    const repos = await createTestRepos();
    const collection = await repos.collections.create(makeCollection());
    const entry = await repos.entries.create(makeEntry(collection.id));
    const media = await repos.media.create(makeMedia());
    const link = await repos.entryMedia.link(
      makeEntryMedia(entry.id, media.id)
    );

    const baseSnapshot = await repos.exportSnapshot({ includeDeleted: true });

    const corruptedSnapshot = {
      ...baseSnapshot,
      appSettings: [],
      collectionEntries: [
        {
          ...entry,
          status: "visited" as unknown as CollectionEntry["status"]
        },
        makeEntry(createId()) // dangling collectionId
      ],
      media: [{ ...media, deletedAt: FIXED_NOW }],
      entryMedia: [link],
      visits: [makeVisit(createId())] // dangling entryId
    };

    const report = validateDatabaseSnapshot(corruptedSnapshot);
    expect(report.ok).toBe(false);

    const codes = new Set(report.issues.map((i) => i.code));
    expect(codes.has("INVALID_APP_SETTINGS_COUNT")).toBe(true);
    expect(codes.has("INVALID_ENTRY_STATUS")).toBe(true);
    expect(codes.has("MISSING_FOREIGN_KEY")).toBe(true);
    expect(codes.has("ACTIVE_LINK_TO_DELETED_MEDIA")).toBe(true);

    // Missing media blob detection when availableStorageKeys does not include media.storageKey
    const missingBlobReport = validateDatabaseSnapshot(baseSnapshot, {
      availableStorageKeys: new Set()
    });
    expect(missingBlobReport.ok).toBe(false);
    expect(missingBlobReport.issues[0]?.code).toBe("MISSING_MEDIA_BLOB");

    // replaceAllData must reject corrupted snapshot without wiping existing data
    await expect(repos.replaceAllData(corruptedSnapshot)).rejects.toThrow(
      /integrity check failed/i
    );
    expect(await repos.collections.getById(collection.id)).toBeDefined();

    await repos.close();
  });
});
