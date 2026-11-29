import { createBackupService } from "@collection-mania/backup";
import type { DatabaseSnapshot, Repositories } from "@collection-mania/database";
import type { BlobStore } from "@collection-mania/media";

export type RuntimeStorageEngine = "dexie" | "sqlite";

export interface StorageSelectionResult {
  engine: RuntimeStorageEngine;
  repos: Repositories;
  blobStore: BlobStore;
  migratedFromDexie: boolean;
  migrationError?: string;
}

export interface BootstrapNativeStorageDeps {
  createDexie: () => { repos: Repositories; blobStore: BlobStore };
  createSqlite: () => Promise<{ repos: Repositories; blobStore: BlobStore }> | {
    repos: Repositories;
    blobStore: BlobStore;
  };
  /** Optional override for platform check (defaults to `true` when invoked for native). */
  isNative: boolean;
}

function hasUserData(snapshot: DatabaseSnapshot): boolean {
  return (
    snapshot.collections.length > 0 ||
    snapshot.collectionEntries.length > 0 ||
    snapshot.media.length > 0
  );
}

/**
 * Selects the storage engine for the current platform and performs one-time
 * safe Dexie -> SQLite migration on Capacitor native when prior Dexie data exists.
 *
 * Rules:
 * - Web (`isNative === false`): strictly uses Dexie + IndexedDbBlobStore and NEVER runs migration.
 * - Native (`isNative === true`):
 *   - Opens SQLite + CapacitorFilesystemBlobStore.
 *   - If SQLite is empty and Dexie already contains user data (collections / entries / media),
 *     migrates via `.collectbox` (`exportCollectbox` -> `importCollectboxReplace`).
 *   - Switches to SQLite ONLY after migration succeeds; NEVER clears Dexie on failure.
 *   - If SQLite init or migration fails, falls back cleanly to Dexie and returns `migrationError`.
 */
export async function bootstrapRuntimeStorage(
  deps: BootstrapNativeStorageDeps
): Promise<StorageSelectionResult> {
  if (!deps.isNative) {
    const dexie = deps.createDexie();
    await dexie.repos.initialize();
    return {
      engine: "dexie",
      repos: dexie.repos,
      blobStore: dexie.blobStore,
      migratedFromDexie: false
    };
  }

  let dexiePair: { repos: Repositories; blobStore: BlobStore } | null = null;
  const ensureDexie = async () => {
    if (!dexiePair) {
      dexiePair = deps.createDexie();
      await dexiePair.repos.initialize();
    }
    return dexiePair;
  };

  let sqlitePair: { repos: Repositories; blobStore: BlobStore } | null = null;
  try {
    sqlitePair = await deps.createSqlite();
    await sqlitePair.repos.initialize();

    const sqliteSnapshot = await sqlitePair.repos.exportSnapshot({
      includeDeleted: true
    });

    if (hasUserData(sqliteSnapshot)) {
      return {
        engine: "sqlite",
        repos: sqlitePair.repos,
        blobStore: sqlitePair.blobStore,
        migratedFromDexie: false
      };
    }

    // SQLite is currently empty -> check whether existing native WebView Dexie holds prior user data
    const dexie = await ensureDexie();
    const dexieSnapshot = await dexie.repos.exportSnapshot({
      includeDeleted: true
    });

    if (!hasUserData(dexieSnapshot)) {
      await dexie.repos.close();
      await dexie.blobStore.close?.();
      return {
        engine: "sqlite",
        repos: sqlitePair.repos,
        blobStore: sqlitePair.blobStore,
        migratedFromDexie: false
      };
    }

    // Migrate Dexie -> SQLite using authoritative `.collectbox` export + replace
    const dexieBackup = createBackupService({
      repos: dexie.repos,
      blobStore: dexie.blobStore
    });
    const sqliteBackup = createBackupService({
      repos: sqlitePair.repos,
      blobStore: sqlitePair.blobStore
    });

    const exported = await dexieBackup.exportCollectbox({
      includesOriginals: true,
      includesThumbnails: true,
      includesDeleted: true,
      recordHistory: false
    });
    const restored = await sqliteBackup.importCollectboxReplace(exported.bytes, {
      recordHistory: false
    });

    if (!restored.integrity.ok) {
      throw new Error("Migrated SQLite integrity check failed");
    }

    await dexie.repos.close();
    await dexie.blobStore.close?.();

    return {
      engine: "sqlite",
      repos: sqlitePair.repos,
      blobStore: sqlitePair.blobStore,
      migratedFromDexie: true
    };
  } catch (error) {
    if (sqlitePair) {
      try {
        await sqlitePair.repos.close();
      } catch {
        // Ignore secondary close error on failed SQLite bootstrap
      }
    }

    const fallbackDexie = await ensureDexie();
    const detail = error instanceof Error ? error.message : String(error);
    return {
      engine: "dexie",
      repos: fallbackDexie.repos,
      blobStore: fallbackDexie.blobStore,
      migratedFromDexie: false,
      migrationError: detail
    };
  }
}
