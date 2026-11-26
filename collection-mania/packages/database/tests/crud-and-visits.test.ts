import { describe, expect, it } from "vitest";
import {
  afterVisitDeleted,
  calculateCompletion,
  createId,
  markVisitedManual,
  type CollectionEntry,
  type Place
} from "@collection-mania/core";
import {
  FIXED_NOW,
  createTestRepos,
  makeCollection,
  makeEntry,
  makeMedia,
  makePlace,
  makeVisit
} from "./helpers.js";

describe("DexieRepositories CRUD, soft delete, Visits, and Transactions", () => {
  it("supports Collection, Place, Entry CRUD and excludes soft-deleted rows by default", async () => {
    const repos = await createTestRepos();
    const collection = await repos.collections.create(makeCollection());
    const place = await repos.places.create(makePlace());
    const entry = await repos.entries.create(
      makeEntry(collection.id, { placeId: place.id, title: "姬路城" })
    );

    expect(await repos.collections.getById(collection.id)).toEqual(collection);
    expect(await repos.places.listByCountry("JP")).toHaveLength(1);
    expect(await repos.entries.listByCollection(collection.id)).toEqual([entry]);
    expect(await repos.entries.listByPlace(place.id)).toEqual([entry]);

    // Soft delete hides row by default, but includeDeleted reveals it for backup/reconcile
    const deletedAt = "2026-11-27T01:00:00.000Z";
    expect(await repos.entries.softDelete(entry.id, deletedAt)).toBe(true);
    expect(await repos.entries.getById(entry.id)).toBeUndefined();
    expect(await repos.entries.listByCollection(collection.id)).toEqual([]);

    const withDeleted = await repos.entries.getById(entry.id, {
      includeDeleted: true
    });
    expect(withDeleted?.deletedAt).toBe(deletedAt);
    expect(
      await repos.entries.listByCollection(collection.id, {
        includeDeleted: true
      })
    ).toHaveLength(1);

    await repos.close();
  });

  it("rejects persisting status='visited', Place.checkinRadiusMeters, and absolute Media storageKey", async () => {
    const repos = await createTestRepos();
    const collection = await repos.collections.create(makeCollection());

    const invalidEntry = {
      ...makeEntry(collection.id),
      status: "visited"
    } as unknown as CollectionEntry;

    await expect(repos.entries.create(invalidEntry)).rejects.toThrow();

    const invalidPlace = {
      ...makePlace(),
      checkinRadiusMeters: 250
    } as unknown as Place;

    await expect(repos.places.create(invalidPlace)).rejects.toThrow();

    await expect(
      repos.media.create(
        makeMedia({ storageKey: "/var/mobile/Containers/photo.jpg" })
      )
    ).rejects.toThrow();

    await repos.close();
  });

  it("enforces foreign keys on Entry and Visit creation", async () => {
    const repos = await createTestRepos();
    const missingCollectionId = createId();
    const missingPlaceId = createId();

    await expect(
      repos.entries.create(makeEntry(missingCollectionId))
    ).rejects.toThrow(/collection not found/i);

    const collection = await repos.collections.create(makeCollection());
    await expect(
      repos.entries.create(
        makeEntry(collection.id, { placeId: missingPlaceId })
      )
    ).rejects.toThrow(/place not found/i);

    await expect(
      repos.visits.create(makeVisit(createId()))
    ).rejects.toThrow(/entry not found/i);

    await repos.close();
  });

  it("derives isVisited from active Visits without mutating Entry.status across create and soft-delete", async () => {
    const repos = await createTestRepos();
    const collection = await repos.collections.create(makeCollection());
    const collectedEntry = await repos.entries.create(
      makeEntry(collection.id, { title: "東京巨蛋", status: "collected" })
    );
    const otherEntry = await repos.entries.create(
      makeEntry(collection.id, { title: "甲子園", status: "not_visited" })
    );

    expect(await repos.visits.isEntryVisited(collectedEntry.id)).toBe(false);

    // Record two manual visits for the same collected entry
    const v1 = markVisitedManual(collectedEntry, {
      visitedAt: "2026-06-01T10:00:00.000Z",
      now: FIXED_NOW
    }).visit;
    const v2 = markVisitedManual(collectedEntry, {
      visitedAt: "2026-09-01T10:00:00.000Z",
      now: FIXED_NOW
    }).visit;

    await repos.runTransaction(async () => {
      await repos.visits.create(v1);
      await repos.visits.create(v2);
    });

    const persistedEntry = await repos.entries.getById(collectedEntry.id);
    expect(persistedEntry?.status).toBe("collected");
    expect(await repos.visits.isEntryVisited(collectedEntry.id)).toBe(true);
    expect(await repos.visits.listActiveByEntry(collectedEntry.id)).toHaveLength(
      2
    );

    // Completion numerator counts collected + 2 visits as +1 only
    const entries = await repos.entries.listByCollection(collection.id);
    const visits = await repos.visits.list();
    const stats = calculateCompletion(
      entries,
      visits,
      collection.completionStatuses
    );
    expect(stats.eligibleCount).toBe(2);
    expect(stats.completedCount).toBe(1);

    // Soft-delete both visits -> isEntryVisited becomes false, collected remains intact
    await repos.visits.softDelete(v1.id, "2026-11-27T02:00:00.000Z");
    expect(await repos.visits.isEntryVisited(collectedEntry.id)).toBe(true);

    await repos.visits.softDelete(v2.id, "2026-11-27T03:00:00.000Z");
    expect(await repos.visits.isEntryVisited(collectedEntry.id)).toBe(false);

    const remainingVisits = await repos.visits.listActiveByEntry(
      collectedEntry.id
    );
    const afterDelete = afterVisitDeleted(persistedEntry!, remainingVisits);
    expect(afterDelete.entry.status).toBe("collected");
    expect(afterDelete.display.isCollected).toBe(true);
    expect(afterDelete.display.isVisited).toBe(false);
    expect(otherEntry.status).toBe("not_visited");

    await repos.close();
  });

  it("rolls back all multi-table writes when runTransaction throws", async () => {
    const repos = await createTestRepos();
    const collection = await repos.collections.create(makeCollection());
    const entry = await repos.entries.create(makeEntry(collection.id));

    await expect(
      repos.runTransaction(async () => {
        await repos.visits.create(makeVisit(entry.id));
        await repos.entries.update({
          ...entry,
          status: "collected",
          updatedAt: "2026-11-27T04:00:00.000Z"
        });
        throw new Error("Simulated failure inside transaction");
      })
    ).rejects.toThrow("Simulated failure inside transaction");

    expect(await repos.visits.listActiveByEntry(entry.id)).toHaveLength(0);
    expect((await repos.entries.getById(entry.id))?.status).toBe("not_visited");

    await repos.close();
  });

  it("supports Translations, Tags, CustomFields, FieldValues, and CatalogTemplates", async () => {
    const repos = await createTestRepos();
    const collection = await repos.collections.create(makeCollection());
    const entry = await repos.entries.create(makeEntry(collection.id));

    const tag = await repos.tags.create({
      id: createId(),
      name: "現存12天守",
      color: "#c0392b",
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    await repos.entryTags.link({
      id: createId(),
      entryId: entry.id,
      tagId: tag.id,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    expect(await repos.entryTags.listByEntry(entry.id)).toHaveLength(1);

    const field = await repos.customFields.create({
      id: createId(),
      collectionId: collection.id,
      key: "stamp_book",
      label: "百名城章頁碼",
      fieldType: "number",
      sortOrder: 0,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    await repos.fieldValues.upsert({
      id: createId(),
      entryId: entry.id,
      fieldId: field.id,
      value: 64,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    // Upserting same (entryId, fieldId) updates existing row rather than duplicating
    await repos.fieldValues.upsert({
      id: createId(),
      entryId: entry.id,
      fieldId: field.id,
      value: 65,
      createdAt: FIXED_NOW,
      updatedAt: "2026-11-27T01:00:00.000Z"
    });
    const values = await repos.fieldValues.listByEntry(entry.id);
    expect(values).toHaveLength(1);
    expect(values[0]?.value).toBe(65);

    await repos.translations.upsert({
      id: createId(),
      ownerType: "entry",
      ownerId: entry.id,
      field: "title",
      locale: "en",
      text: "Matsue Castle",
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    await repos.translations.upsert({
      id: createId(),
      ownerType: "entry",
      ownerId: entry.id,
      field: "title",
      locale: "ja",
      text: "松江城",
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    expect(await repos.translations.listByOwner("entry", entry.id)).toHaveLength(
      2
    );

    await repos.catalogTemplates.upsert({
      id: "jp-castles@1.0.0",
      templateId: "jp-castles",
      templateVersion: "1.0.0",
      title: "日本百名城（樣本）",
      sourceName: "Dev Sample",
      license: "UNVERIFIED-DEV-ONLY",
      attribution: "Dev sample only",
      retrievedAt: FIXED_NOW,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    await repos.catalogTemplates.upsertEntries([
      {
        id: "jp-castles@1.0.0#matsue",
        templateId: "jp-castles",
        templateVersion: "1.0.0",
        templateEntryId: "matsue",
        title: "松江城",
        sortOrder: 64,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      }
    ]);
    expect(
      await repos.catalogTemplates.getByTemplateVersion("jp-castles", "1.0.0")
    ).toBeDefined();
    expect(
      await repos.catalogTemplates.listEntries("jp-castles", "1.0.0")
    ).toHaveLength(1);

    await repos.close();
  });
});
