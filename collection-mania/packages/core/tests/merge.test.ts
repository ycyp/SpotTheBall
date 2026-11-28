import { describe, expect, it } from "vitest";
import {
  APP_SETTINGS_ID,
  canonicalEqual,
  createId,
  decideRowMerge,
  editedAfterCreate,
  entryStatusSchema,
  mergeById,
  mergeTable,
  type AppSettings,
  type CollectionEntry,
  type Media,
  type Visit
} from "../src/index.js";
import { FIXED_NOW, makeEntry, makeSettings, makeVisit } from "./helpers.js";

const T0 = FIXED_NOW; // 2026-11-27T00:00:00.000Z
const T1 = "2026-11-27T01:00:00.000Z";
const T2 = "2026-11-27T02:00:00.000Z";

function makeMedia(overrides: Partial<Media> = {}): Media {
  const id = overrides.id ?? createId();
  return {
    id,
    kind: "photo",
    mimeType: "image/jpeg",
    storageKey: `${id}.jpg`,
    sizeBytes: 12345,
    sha256: "a".repeat(64),
    exifStripped: true,
    createdAt: T0,
    updatedAt: T0,
    ...overrides
  };
}

describe("Phase 3 Merge Domain Rules (Spec v1.2 §11.2, ARCHITECTURE.md §7)", () => {
  it("1. incoming-only UUID -> insert; local-only UUID -> keep-local", () => {
    const localOnly = makeEntry({ title: "本機松江城" });
    const incomingOnly = makeEntry({ title: "備份姬路城" });

    const res = mergeTable([localOnly], [incomingOnly]);

    expect(res.kept).toEqual([localOnly]);
    expect(res.inserted).toEqual([incomingOnly]);
    expect(res.takenIncoming).toEqual([]);
    expect(res.conflicts).toEqual([]);
  });

  it("2. same UUID and canonical-equal fields -> keep-local (no-op), conflicts empty", () => {
    const id = createId();
    const collectionId = createId();

    const local: CollectionEntry = {
      id,
      collectionId,
      title: "東京巨蛋",
      status: "collected",
      sortOrder: 1,
      attributes: { league: "NPB", seats: [1, 2] },
      description: undefined,
      createdAt: T0,
      updatedAt: T1
    };
    // Different key order, omitted undefined optional key
    const incoming: CollectionEntry = {
      status: "collected",
      sortOrder: 1,
      title: "東京巨蛋",
      collectionId,
      id,
      attributes: { seats: [1, 2], league: "NPB" },
      createdAt: T0,
      updatedAt: T1
    };

    expect(canonicalEqual(local, incoming)).toBe(true);
    expect(decideRowMerge(local, incoming)).toEqual({
      kind: "keep-local",
      id,
      row: local,
      reason: "identical"
    });

    const res = mergeTable([local], [incoming]);
    expect(res.kept).toEqual([local]);
    expect(res.inserted).toEqual([]);
    expect(res.takenIncoming).toEqual([]);
    expect(res.conflicts).toEqual([]);
  });

  it("3. local untouched (updatedAt === createdAt), incoming newer & different -> take-incoming (not conflict)", () => {
    const local = makeEntry({
      title: "松江城",
      status: "not_visited",
      createdAt: T0,
      updatedAt: T0
    });
    const incoming: CollectionEntry = {
      ...local,
      title: "國寶松江城",
      status: "collected",
      updatedAt: T1
    };

    expect(editedAfterCreate(local)).toBe(false);
    expect(editedAfterCreate(incoming)).toBe(true);

    const res = mergeTable([local], [incoming]);
    expect(res.takenIncoming).toEqual([incoming]);
    expect(res.kept).toEqual([]);
    expect(res.inserted).toEqual([]);
    expect(res.conflicts).toEqual([]);
  });

  it("keeps local when incoming is untouched (updatedAt === createdAt) and local is newer", () => {
    const incoming = makeEntry({
      title: "松江城",
      createdAt: T0,
      updatedAt: T0
    });
    const local: CollectionEntry = {
      ...incoming,
      title: "松江城（本機已改）",
      updatedAt: T1
    };

    const res = mergeTable([local], [incoming]);
    expect(res.kept).toEqual([local]);
    expect(res.takenIncoming).toEqual([]);
    expect(res.conflicts).toEqual([]);
  });

  it("4. both editedAfterCreate with differing title/notes/status/sha256/deletedAt -> conflict (never picks winner)", () => {
    // Entry title/status divergence (even though incoming has newer updatedAt T2 > T1!)
    const localEntry = makeEntry({
      title: "本機標題",
      status: "planned",
      createdAt: T0,
      updatedAt: T1
    });
    const incomingEntry: CollectionEntry = {
      ...localEntry,
      title: "備份標題",
      status: "collected",
      updatedAt: T2
    };

    const entryRes = mergeTable([localEntry], [incomingEntry]);
    expect(entryRes.kept).toEqual([]);
    expect(entryRes.inserted).toEqual([]);
    expect(entryRes.takenIncoming).toEqual([]);
    expect(entryRes.conflicts).toEqual([
      {
        id: localEntry.id,
        local: localEntry,
        incoming: incomingEntry,
        reason: "both-edited"
      }
    ]);

    // Visit notes divergence
    const localVisit = makeVisit(localEntry.id, {
      notes: "本機心得",
      createdAt: T0,
      updatedAt: T1
    });
    const incomingVisit: Visit = {
      ...localVisit,
      notes: "備份心得",
      updatedAt: T2
    };
    const visitRes = mergeTable([localVisit], [incomingVisit]);
    expect(visitRes.conflicts).toHaveLength(1);
    expect(visitRes.conflicts[0]).toMatchObject({
      id: localVisit.id,
      local: localVisit,
      incoming: incomingVisit,
      reason: "both-edited"
    });
    expect(visitRes.kept).toEqual([]);
    expect(visitRes.takenIncoming).toEqual([]);

    // Media same ID with different sha256 -> conflict (never silently overwrite blob)
    const localMedia = makeMedia({
      sha256: "a".repeat(64),
      createdAt: T0,
      updatedAt: T1
    });
    const incomingMedia: Media = {
      ...localMedia,
      sha256: "b".repeat(64),
      updatedAt: T2
    };
    const mediaRes = mergeTable([localMedia], [incomingMedia]);
    expect(mediaRes.conflicts).toHaveLength(1);
    expect(mediaRes.conflicts[0]?.local.sha256).toBe("a".repeat(64));
    expect(mediaRes.conflicts[0]?.incoming.sha256).toBe("b".repeat(64));
    expect(mediaRes.takenIncoming).toEqual([]);

    // Soft-delete divergence (one side soft-deleted, other side edited) -> conflict
    const localDeleted: CollectionEntry = {
      ...localEntry,
      deletedAt: T1,
      updatedAt: T1
    };
    const deletedRes = mergeTable([localDeleted], [incomingEntry]);
    expect(deletedRes.conflicts).toHaveLength(1);
    expect(deletedRes.conflicts[0]?.reason).toBe("both-edited");
  });

  it("5. same updatedAt with different content -> conflict (even when neither is editedAfterCreate)", () => {
    const local = makeEntry({
      title: "版本 A",
      createdAt: T0,
      updatedAt: T0
    });
    const incoming: CollectionEntry = {
      ...local,
      title: "版本 B",
      createdAt: T0,
      updatedAt: T0
    };

    const res = mergeTable([local], [incoming]);
    expect(res.kept).toEqual([]);
    expect(res.inserted).toEqual([]);
    expect(res.takenIncoming).toEqual([]);
    expect(res.conflicts).toEqual([
      {
        id: local.id,
        local,
        incoming,
        reason: "same-updated-at"
      }
    ]);
  });

  it("handles singleton AppSettings (id='singleton') with the same merge rules", () => {
    const localSettings = makeSettings({
      id: APP_SETTINGS_ID,
      defaultCheckinRadiusMeters: 200,
      createdAt: T0,
      updatedAt: T0
    });
    const incomingSettings: AppSettings = {
      ...localSettings,
      defaultCheckinRadiusMeters: 300,
      updatedAt: T1
    };

    const autoMerge = mergeTable([localSettings], [incomingSettings]);
    expect(autoMerge.takenIncoming).toEqual([incomingSettings]);
    expect(autoMerge.conflicts).toEqual([]);

    const editedLocal: AppSettings = {
      ...localSettings,
      defaultCheckinRadiusMeters: 250,
      updatedAt: T1
    };
    const editedIncoming: AppSettings = {
      ...localSettings,
      defaultCheckinRadiusMeters: 350,
      updatedAt: T2
    };
    const conflictMerge = mergeTable([editedLocal], [editedIncoming]);
    expect(conflictMerge.conflicts).toHaveLength(1);
    expect(conflictMerge.conflicts[0]?.id).toBe(APP_SETTINGS_ID);
  });

  it("6. never converts CollectionEntry.status to 'visited' even when merging incoming Visits for that entry", () => {
    const localEntry = makeEntry({
      title: "松本城",
      status: "collected",
      createdAt: T0,
      updatedAt: T0
    });
    const incomingVisit = makeVisit(localEntry.id, {
      checkinMethod: "gps",
      latitude: 36.2387,
      longitude: 137.9689,
      accuracy: 15,
      distanceToTarget: 42,
      createdAt: T1,
      updatedAt: T1
    });

    const merged = mergeById(
      {
        collectionEntries: [localEntry],
        visits: [] as Visit[]
      },
      {
        collectionEntries: [localEntry],
        visits: [incomingVisit]
      }
    );

    expect(merged.hasConflicts).toBe(false);
    expect(merged.tables.collectionEntries.kept).toEqual([localEntry]);
    expect(merged.tables.collectionEntries.kept[0]?.status).toBe("collected");
    expect(
      entryStatusSchema.safeParse(
        merged.tables.collectionEntries.kept[0]?.status
      ).success
    ).toBe(true);
    expect(merged.tables.visits.inserted).toEqual([incomingVisit]);
    expect(merged.summary).toEqual({
      keptCount: 1,
      insertedCount: 1,
      takenIncomingCount: 0,
      conflictCount: 0
    });
  });

  it("7. merges two Entries sharing the same Place with different checkinRadiusMeters independently by their own IDs", () => {
    const sharedPlaceId = createId();
    const entryA = makeEntry({
      placeId: sharedPlaceId,
      title: "東京巨蛋（球場護照）",
      checkinRadiusMeters: 400,
      createdAt: T0,
      updatedAt: T1
    });
    const entryB = makeEntry({
      placeId: sharedPlaceId,
      title: "東京巨蛋（建築巡禮）",
      checkinRadiusMeters: 120,
      createdAt: T0,
      updatedAt: T1
    });

    const res = mergeTable([entryA], [entryB]);
    expect(res.conflicts).toEqual([]);
    expect(res.kept).toEqual([entryA]);
    expect(res.inserted).toEqual([entryB]);
    expect(res.kept[0]?.checkinRadiusMeters).toBe(400);
    expect(res.inserted[0]?.checkinRadiusMeters).toBe(120);
  });

  it("rejects duplicate IDs within the same side and mismatched IDs in decideRowMerge", () => {
    const a = makeEntry();
    const b = makeEntry();

    expect(() => decideRowMerge(a, b)).toThrow(/different ids/i);
    expect(() => mergeTable([a, { ...a }], [])).toThrow(/Duplicate row id/i);
  });
});
