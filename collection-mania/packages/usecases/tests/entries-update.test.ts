import { describe, expect, it } from "vitest";
import { FIXED_NOW, setupUseCasesEnv } from "./helpers.js";

const UPDATED_NOW = "2026-11-27T01:00:00.000Z";
const SECOND_UPDATED_NOW = "2026-11-27T02:00:00.000Z";
const THIRD_UPDATED_NOW = "2026-11-27T03:00:00.000Z";
const MISSING_ENTRY_ID = "01900000-0000-7000-8000-000000000000";

type Env = Awaited<ReturnType<typeof setupUseCasesEnv>>;

async function createCollection(env: Env, templated = false) {
  return env.useCases.collections.createCollection({
    name: "日本職棒球場",
    collectionType: "curated",
    ...(templated
      ? { templateId: "npb-stadiums", templateVersion: "0.1.0" }
      : {}),
    now: FIXED_NOW
  });
}

describe("EntryUseCases.updateEntry / setEntryStatus", () => {
  it("updates only the title, preserves other fields, and leaves user-modified tracking off for non-template entries", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await createCollection(env);
      const created = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "明治神宮野球場",
        description: "養樂多主場",
        status: "planned",
        attributes: { capacity: 37933 },
        checkinRadiusMeters: 300,
        now: FIXED_NOW
      });

      const updated = await env.useCases.entries.updateEntry(created.id, {
        title: "神宮球場",
        now: UPDATED_NOW
      });

      expect(updated).toEqual({
        ...created,
        title: "神宮球場",
        updatedAt: UPDATED_NOW
      });
      expect(updated.isUserModified).toBe(false);
      expect(updated.userModifiedFields).toEqual([]);
      expect(updated.userModifiedAt).toBeUndefined();

      const detail = await env.useCases.entries.getEntryDetail(created.id);
      expect(detail?.entry).toEqual(updated);
    } finally {
      await env.cleanup();
    }
  });

  it("clears description, placeId, attributes and checkinRadiusMeters with null and falls back to the default radius", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await createCollection(env);
      const place = await env.useCases.places.createPlace({
        name: "阪神甲子園球場",
        latitude: 34.7213,
        longitude: 135.3616,
        now: FIXED_NOW
      });
      const created = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "甲子園",
        status: "planned",
        description: "高校野球聖地",
        placeId: place.id,
        attributes: { team: "阪神" },
        checkinRadiusMeters: 450,
        now: FIXED_NOW
      });

      // Precondition: every field holds a value before the null patch
      const before = await env.useCases.entries.getEntryDetail(created.id);
      expect(before?.entry.description).toBe("高校野球聖地");
      expect(before?.entry.placeId).toBe(place.id);
      expect(before?.place?.id).toBe(place.id);
      expect(before?.entry.attributes).toEqual({ team: "阪神" });
      expect(before?.effectiveCheckinRadiusMeters).toBe(450);

      const updated = await env.useCases.entries.updateEntry(created.id, {
        description: null,
        placeId: null,
        attributes: null,
        checkinRadiusMeters: null,
        now: UPDATED_NOW
      });
      expect(updated.title).toBe("甲子園");
      expect(updated.description).toBeUndefined();
      expect(updated.placeId).toBeUndefined();
      expect(updated.attributes).toBeUndefined();
      expect(updated.checkinRadiusMeters).toBeUndefined();
      expect(updated.status).toBe("planned");
      expect(updated.isUserModified).toBe(false);
      expect(updated.createdAt).toBe(FIXED_NOW);
      expect(updated.updatedAt).toBe(UPDATED_NOW);

      const after = await env.useCases.entries.getEntryDetail(created.id);
      expect(after?.entry.description).toBeUndefined();
      expect(after?.entry.placeId).toBeUndefined();
      expect(after?.place).toBeUndefined();
      expect(after?.entry.attributes).toBeUndefined();
      expect(after?.entry.checkinRadiusMeters).toBeUndefined();
      expect(after?.effectiveCheckinRadiusMeters).toBe(200);
      // The Place itself is untouched; only the entry's reference is cleared
      expect(await env.useCases.places.getPlace(place.id)).toEqual(place);
    } finally {
      await env.cleanup();
    }
  });

  it("merges userModifiedFields without duplicates across edits and ignores non-template fields on template entries", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await createCollection(env, true);
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "東京ドーム",
        templateId: "npb-stadiums",
        templateEntryId: "tokyo-dome",
        templateVersion: "0.1.0",
        now: FIXED_NOW
      });
      expect(entry.isUserModified).toBe(false);
      expect(entry.userModifiedFields).toEqual([]);

      const first = await env.useCases.entries.updateEntry(entry.id, {
        title: "東京巨蛋",
        now: UPDATED_NOW
      });
      expect(first.isUserModified).toBe(true);
      expect(first.userModifiedFields).toEqual(["title"]);
      expect(first.userModifiedAt).toBe(UPDATED_NOW);

      const second = await env.useCases.entries.updateEntry(entry.id, {
        title: "東京巨蛋（再改）",
        description: "讀賣巨人主場",
        now: SECOND_UPDATED_NOW
      });
      expect(second.userModifiedFields).toEqual(["title", "description"]);
      expect(second.userModifiedAt).toBe(SECOND_UPDATED_NOW);

      // status and sortOrder are user state, not template content
      const third = await env.useCases.entries.updateEntry(entry.id, {
        status: "collected",
        sortOrder: 5,
        now: THIRD_UPDATED_NOW
      });
      expect(third.status).toBe("collected");
      expect(third.sortOrder).toBe(5);
      expect(third.isUserModified).toBe(true);
      expect(third.userModifiedFields).toEqual(["title", "description"]);
      expect(third.userModifiedAt).toBe(SECOND_UPDATED_NOW);
      expect(third.updatedAt).toBe(THIRD_UPDATED_NOW);
    } finally {
      await env.cleanup();
    }
  });

  it("setEntryStatus changes the stored status while existing visits keep the entry visited", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await createCollection(env);
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "京セラドーム大阪",
        status: "collected",
        now: FIXED_NOW
      });
      const { visit } = await env.useCases.visits.markVisitedManual(entry.id, {
        visitedAt: "2026-10-01T09:00:00.000Z",
        now: FIXED_NOW
      });

      const before = await env.useCases.entries.getEntryDetail(entry.id);
      expect(before?.entry.status).toBe("collected");
      expect(before?.display.badges).toEqual(["collected", "visited"]);

      const updated = await env.useCases.entries.setEntryStatus(
        entry.id,
        "planned",
        UPDATED_NOW
      );
      expect(updated.status).toBe("planned");
      expect(updated.updatedAt).toBe(UPDATED_NOW);

      const detail = await env.useCases.entries.getEntryDetail(entry.id);
      expect(detail?.entry.status).toBe("planned");
      expect(detail?.visits.map((v) => v.id)).toEqual([visit.id]);
      expect(detail?.display.isVisited).toBe(true);
      expect(detail?.display.badges).toEqual(["visited"]);
    } finally {
      await env.cleanup();
    }
  });

  it("rejects updateEntry and setEntryStatus for a missing entry", async () => {
    const env = await setupUseCasesEnv();
    try {
      await expect(
        env.useCases.entries.updateEntry(MISSING_ENTRY_ID, {
          title: "不存在",
          now: UPDATED_NOW
        })
      ).rejects.toThrow(`CollectionEntry not found: ${MISSING_ENTRY_ID}`);
      await expect(
        env.useCases.entries.setEntryStatus(
          MISSING_ENTRY_ID,
          "collected",
          UPDATED_NOW
        )
      ).rejects.toThrow(`CollectionEntry not found: ${MISSING_ENTRY_ID}`);
    } finally {
      await env.cleanup();
    }
  });
});
