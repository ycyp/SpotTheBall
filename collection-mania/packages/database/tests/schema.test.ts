import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import {
  APP_SETTINGS_ID,
  DEFAULT_ACCURACY_METERS,
  DEFAULT_CHECKIN_RADIUS_METERS,
  DEFAULT_UI_LOCALE,
  SCHEMA_VERSION
} from "@collection-mania/core";
import {
  CollectboxDexie,
  DEXIE_DATABASE_NAME,
  DEXIE_SCHEMA_V1,
  checkBackupSchemaCompatibility
} from "../src/index.js";
import {
  createTestRepos,
  makeCollection,
  makeEntry,
  makeEntryMedia,
  makeMedia
} from "./helpers.js";

describe("Dexie schema version 1 & initialization (DATABASE_SCHEMA.md §3–§4, §7)", () => {
  it("defines default database name 'collectbox' with all 22 version 1 tables", async () => {
    const db = new CollectboxDexie({
      indexedDB: new IDBFactory(),
      IDBKeyRange
    });
    expect(db.name).toBe(DEXIE_DATABASE_NAME);
    expect(db.verno).toBe(1);

    const expectedTables = Object.keys(DEXIE_SCHEMA_V1).sort();
    const actualTables = db.tables.map((t) => t.name).sort();
    expect(actualTables).toEqual(expectedTables);
    expect(actualTables).toHaveLength(22);

    // Phase 4/5 placeholder tables exist empty in v1
    expect(actualTables).toContain("achievements");
    expect(actualTables).toContain("collectionShares");
    expect(actualTables).toContain("appDevices");
    expect(actualTables).toContain("syncOperations");

    db.close();
  });

  it("initializes schema_migrations version 1 and singleton app_settings idempotently", async () => {
    const repos = await createTestRepos();
    await repos.initialize(); // second call must remain idempotent

    expect(await repos.getSchemaVersion()).toBe(SCHEMA_VERSION);

    const settings = await repos.settings.get();
    expect(settings.id).toBe(APP_SETTINGS_ID);
    expect(settings.schemaVersion).toBe(SCHEMA_VERSION);
    expect(settings.defaultCheckinRadiusMeters).toBe(
      DEFAULT_CHECKIN_RADIUS_METERS
    );
    expect(settings.defaultAccuracyMeters).toBe(DEFAULT_ACCURACY_METERS);
    expect(settings.uiLocale).toBe(DEFAULT_UI_LOCALE);

    const allSettingsRows = await repos.db.appSettings.toArray();
    expect(allSettingsRows).toHaveLength(1);

    const updated = await repos.settings.update({
      defaultCheckinRadiusMeters: 350,
      uiLocale: "ja"
    });
    expect(updated.defaultCheckinRadiusMeters).toBe(350);
    expect(updated.uiLocale).toBe("ja");
    expect((await repos.db.appSettings.toArray()).length).toBe(1);

    await repos.close();
  });

  it("stores booleans as 0 | 1 in Dexie rows while exposing Domain booleans in Repository I/O", async () => {
    const repos = await createTestRepos();
    const collection = await repos.collections.create(makeCollection());
    const entry = await repos.entries.create(
      makeEntry(collection.id, { isUserModified: true })
    );
    const media = await repos.media.create(makeMedia({ exifStripped: true }));
    const link = await repos.entryMedia.link(
      makeEntryMedia(entry.id, media.id, { isCover: true })
    );

    // Domain I/O returns boolean
    expect(entry.isUserModified).toBe(true);
    expect(media.exifStripped).toBe(true);
    expect(link.isCover).toBe(true);

    // Underlying Dexie rows store 0 | 1 per DATABASE_SCHEMA.md §4
    const rawEntry = await repos.db.collectionEntries.get(entry.id);
    const rawMedia = await repos.db.media.get(media.id);
    const rawLink = await repos.db.entryMedia.get(link.id);
    expect(rawEntry?.isUserModified).toBe(1);
    expect(rawMedia?.exifStripped).toBe(1);
    expect(rawLink?.isCover).toBe(1);

    await repos.close();
  });

  it("checks backup schemaVersion compatibility per DATABASE_SCHEMA.md §7", () => {
    expect(checkBackupSchemaCompatibility(1, 1)).toEqual({
      compatible: true,
      appSchemaVersion: 1,
      backupSchemaVersion: 1
    });

    expect(checkBackupSchemaCompatibility(2, 1)).toEqual({
      compatible: false,
      appSchemaVersion: 1,
      backupSchemaVersion: 2,
      reason: "newer_schema_unsupported"
    });

    expect(checkBackupSchemaCompatibility(1, 2)).toEqual({
      compatible: false,
      appSchemaVersion: 2,
      backupSchemaVersion: 1,
      reason: "older_schema_migration_unavailable"
    });

    expect(checkBackupSchemaCompatibility(0, 1).reason).toBe(
      "invalid_schema_version"
    );
  });
});
