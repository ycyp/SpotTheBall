import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, createId } from "@collection-mania/core";
import {
  DEXIE_SCHEMA_V1,
  SCHEMA_MIGRATIONS,
  createDexieRepositories,
  runSchemaMigrations,
  type SchemaMigrationRecord
} from "../src/index.js";
import {
  FIXED_NOW,
  createTestRepos,
  makeCollection,
  makeEntry
} from "./helpers.js";

describe("Phase 3 Schema Migration Runner (v1 no-op, DATABASE_SCHEMA.md §7)", () => {
  it("keeps SCHEMA_VERSION at 1 with only the v1 no-op migration and no extra tables", () => {
    expect(SCHEMA_VERSION).toBe(1);
    expect(SCHEMA_MIGRATIONS).toHaveLength(1);
    expect(SCHEMA_MIGRATIONS[0]?.version).toBe(1);
    expect(Object.keys(DEXIE_SCHEMA_V1)).toHaveLength(22);
    expect("importConflicts" in DEXIE_SCHEMA_V1).toBe(false);
  });

  it("initialize() and runMigrations() are idempotent on v1 and preserve all existing rows", async () => {
    const repos = createDexieRepositories({
      databaseName: `collectbox-migrate-${createId()}`,
      indexedDB: new IDBFactory(),
      IDBKeyRange
    });

    try {
      // First initialize applies v1
      await repos.initialize();
      const firstMigrations = await repos.db.schemaMigrations.toArray();
      expect(firstMigrations).toHaveLength(1);
      expect(firstMigrations[0]?.version).toBe(1);
      const originalAppliedAt = firstMigrations[0]?.appliedAt;

      // Seed business data to confirm re-running migrations is strictly no-op
      const col = await repos.collections.create(makeCollection());
      const entry = await repos.entries.create(
        makeEntry(col.id, { status: "collected" })
      );

      // Second initialize + explicit runMigrations must be no-op & idempotent
      await repos.initialize();
      const secondRun = await repos.runMigrations("2026-11-29T00:00:00.000Z");

      expect(secondRun).toEqual({
        previousVersion: 1,
        currentVersion: 1,
        targetVersion: 1,
        appliedVersions: []
      });

      const afterMigrations = await repos.db.schemaMigrations.toArray();
      expect(afterMigrations).toHaveLength(1);
      expect(afterMigrations[0]).toEqual({
        version: 1,
        appliedAt: originalAppliedAt
      });

      expect(await repos.getSchemaVersion()).toBe(1);
      expect((await repos.settings.get()).schemaVersion).toBe(1);

      // Existing data completely untouched
      expect(await repos.collections.getById(col.id)).toEqual(col);
      expect(await repos.entries.getById(entry.id)).toEqual(entry);
    } finally {
      await repos.close();
    }
  });

  it("applies v1 once on an empty store and refuses to downgrade from a future version (v2 > v1)", async () => {
    const records: SchemaMigrationRecord[] = [];
    const memoryStore = {
      async listAppliedMigrations() {
        return [...records];
      },
      async recordMigration(record: SchemaMigrationRecord) {
        records.push(record);
      }
    };

    const first = await runSchemaMigrations(memoryStore, { now: FIXED_NOW });
    expect(first).toEqual({
      previousVersion: 0,
      currentVersion: 1,
      targetVersion: 1,
      appliedVersions: [1]
    });
    expect(records).toEqual([{ version: 1, appliedAt: FIXED_NOW }]);

    const second = await runSchemaMigrations(memoryStore, {
      now: "2026-11-29T00:00:00.000Z"
    });
    expect(second).toEqual({
      previousVersion: 1,
      currentVersion: 1,
      targetVersion: 1,
      appliedVersions: []
    });
    expect(records).toHaveLength(1);

    // Simulate future schema version 2 -> runner must refuse downgrade
    records.push({ version: 2, appliedAt: "2027-01-01T00:00:00.000Z" });
    await expect(runSchemaMigrations(memoryStore)).rejects.toThrow(
      /newer than supported target version/i
    );
  });

  it("Dexie getSchemaVersion() reads schema_migrations.version === 1 after repeated initialize()", async () => {
    const repos = await createTestRepos();
    try {
      await repos.initialize();
      expect(await repos.getSchemaVersion()).toBe(1);
      expect(await repos.db.schemaMigrations.count()).toBe(1);
    } finally {
      await repos.close();
    }
  });
});
