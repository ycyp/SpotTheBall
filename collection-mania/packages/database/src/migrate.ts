import { SCHEMA_VERSION, type ISODateTime } from "@collection-mania/core";
import type { SchemaMigrationRecord } from "./repositories.js";

export interface SchemaMigrationDefinition {
  version: number;
  name: string;
  up: () => Promise<void> | void;
}

export interface MigrationStoreAdapter {
  listAppliedMigrations(): Promise<SchemaMigrationRecord[]>;
  recordMigration(record: SchemaMigrationRecord): Promise<void>;
}

export interface RunSchemaMigrationsOptions {
  targetVersion?: number;
  migrations?: readonly SchemaMigrationDefinition[];
  now?: ISODateTime;
}

export interface MigrationRunResult {
  previousVersion: number;
  currentVersion: number;
  targetVersion: number;
  appliedVersions: number[];
}

/**
 * Registered schema migrations (DATABASE_SCHEMA.md §7, AGENTS.md Phase 3).
 * Single source of truth is `schema_migrations.version`; target remains 1 until
 * a future schema change requires bumping `SCHEMA_VERSION`.
 *
 * v1 `up` is a strict no-op: does not alter tables or business rows.
 */
export const SCHEMA_MIGRATIONS: readonly SchemaMigrationDefinition[] = [
  {
    version: SCHEMA_VERSION,
    name: "v1_baseline_noop",
    up: () => {
      // Baseline schema v1 is defined by the storage adapter (Dexie version(1) / SQLite DDL v1).
      // Intentionally no-op: preserves all rows and table definitions as-is.
    }
  }
];

/**
 * Platform-agnostic schema migration runner (Dexie Web / future SQLite Mobile).
 * - Idempotent when database is already at `targetVersion` (v1).
 * - Refuses to downgrade if persisted `schema_migrations.version` > `targetVersion`.
 */
export async function runSchemaMigrations(
  store: MigrationStoreAdapter,
  options: RunSchemaMigrationsOptions = {}
): Promise<MigrationRunResult> {
  const targetVersion = options.targetVersion ?? SCHEMA_VERSION;
  const registry = options.migrations ?? SCHEMA_MIGRATIONS;
  const now = options.now ?? new Date().toISOString();

  const seenVersions = new Set<number>();
  for (const migration of registry) {
    if (seenVersions.has(migration.version)) {
      throw new Error(
        `Duplicate migration definition for schema version ${migration.version}`
      );
    }
    seenVersions.add(migration.version);
  }

  const applied = await store.listAppliedMigrations();
  const previousVersion = applied.reduce(
    (max, record) => (record.version > max ? record.version : max),
    0
  );

  if (previousVersion > targetVersion) {
    throw new Error(
      `Database schema version (${previousVersion}) is newer than supported target version (${targetVersion}); downgrade is not supported.`
    );
  }

  const pending = [...registry]
    .filter((m) => m.version > previousVersion && m.version <= targetVersion)
    .sort((a, b) => a.version - b.version);

  const appliedVersions: number[] = [];
  let currentVersion = previousVersion;

  for (const migration of pending) {
    await migration.up();
    await store.recordMigration({
      version: migration.version,
      appliedAt: now
    });
    appliedVersions.push(migration.version);
    currentVersion = migration.version;
  }

  return {
    previousVersion,
    currentVersion,
    targetVersion,
    appliedVersions
  };
}
