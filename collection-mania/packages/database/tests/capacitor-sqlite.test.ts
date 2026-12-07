import Database from "better-sqlite3";
import { describe, expect, it, vi } from "vitest";
import { SCHEMA_VERSION } from "@collection-mania/core";
import {
  CAPACITOR_SQLITE_DB_NAME,
  createCapacitorSqliteRepositories,
  type CapacitorSqlitePluginLike
} from "../src/capacitor-sqlite/index.js";
import {
  FIXED_NOW,
  makeCollection,
  makeEntry,
  makeEntryMedia,
  makeMedia,
  makePlace,
  makeVisit
} from "./helpers.js";

/**
 * Mock `@capacitor-community/sqlite` plugin backed by an in-memory SQLite engine
 * so we verify both Capacitor plugin calls AND real SQL/FK/CHECK/transaction semantics
 * without needing an Android/iOS emulator.
 */
function createMockCapacitorSqlitePlugin() {
  let memDb: Database.Database | null = null;
  let connected = false;
  let opened = false;

  const plugin: CapacitorSqlitePluginLike = {
    isDBOpen: vi.fn(async () => ({ result: opened })),
    createConnection: vi.fn(async ({ database }) => {
      // Mirrors the native plugin: a second createConnection for the same DB throws.
      if (connected) {
        throw new Error(`CreateConnection: Connection ${database} already exists`);
      }
      memDb = new Database(":memory:");
      connected = true;
    }),
    open: vi.fn(async () => {
      opened = true;
    }),
    close: vi.fn(async () => {
      opened = false;
    }),
    closeConnection: vi.fn(async () => {
      if (memDb?.open) {
        memDb.close();
      }
      connected = false;
    }),
    execute: vi.fn(async ({ statements }) => {
      if (!memDb) throw new Error("DB not connected");
      memDb.exec(statements ?? "");
      return { changes: { changes: 0 } };
    }),
    run: vi.fn(async ({ statement, values = [] }) => {
      if (!memDb) throw new Error("DB not connected");
      const info = memDb.prepare(statement ?? "").run(...values);
      return { changes: { changes: info.changes } };
    }),
    query: vi.fn(async ({ statement, values = [] }) => {
      if (!memDb) throw new Error("DB not connected");
      const rows = memDb.prepare(statement ?? "").all(...values);
      return { values: rows };
    }),
    beginTransaction: vi.fn(async () => {
      memDb?.exec("BEGIN IMMEDIATE");
      return { changes: { changes: 0 } };
    }),
    commitTransaction: vi.fn(async () => {
      memDb?.exec("COMMIT");
      return { changes: { changes: 0 } };
    }),
    rollbackTransaction: vi.fn(async () => {
      if (memDb?.inTransaction) {
        memDb.exec("ROLLBACK");
      }
      return { changes: { changes: 0 } };
    })
  };

  return { plugin };
}

describe("CapacitorSqliteConnection + SqliteRepositories (mocked @capacitor-community/sqlite plugin)", () => {
  it("opens connection, applies v1 DDL + PRAGMA foreign_keys=ON, runs CRUD/visits/media refs, and enforces domain constraints", async () => {
    const { plugin } = createMockCapacitorSqlitePlugin();
    const repos = createCapacitorSqliteRepositories({ plugin });

    try {
      await repos.initialize();
      expect(plugin.createConnection).toHaveBeenCalledWith({
        database: CAPACITOR_SQLITE_DB_NAME,
        version: SCHEMA_VERSION,
        encrypted: false,
        mode: "no-encryption",
        readonly: false
      });
      expect(plugin.open).toHaveBeenCalledTimes(1);
      expect(await repos.getSchemaVersion()).toBe(SCHEMA_VERSION);

      const col = await repos.collections.create(
        makeCollection({ name: "Capacitor 原生清單" })
      );
      const place = await repos.places.create(makePlace({ name: "松江城" }));
      const entry = await repos.entries.create(
        makeEntry(col.id, {
          placeId: place.id,
          title: "松江城",
          status: "collected",
          checkinRadiusMeters: 280
        })
      );
      const visit = await repos.visits.create(makeVisit(entry.id));
      const media = await repos.media.create(makeMedia());
      const link = await repos.entryMedia.link(
        makeEntryMedia(entry.id, media.id, { isCover: true })
      );

      expect(await repos.visits.isEntryVisited(entry.id)).toBe(true);
      expect((await repos.entries.getById(entry.id))?.status).toBe("collected");
      expect(await repos.media.countActiveRefs(media.id)).toEqual({
        total: 1,
        entryMedia: 1,
        visitMedia: 0,
        collectionCovers: 0
      });

      // Soft-delete visit -> status stays collected
      await repos.visits.softDelete(visit.id, FIXED_NOW);
      expect(await repos.visits.isEntryVisited(entry.id)).toBe(false);
      expect((await repos.entries.getById(entry.id))?.status).toBe("collected");

      // Detach link -> softDeleteIfUnreferenced deletes media
      await repos.entryMedia.softDelete(link.id, FIXED_NOW);
      expect(await repos.media.softDeleteIfUnreferenced(media.id)).toEqual({
        deleted: true,
        remainingRefs: 0
      });

      // Domain & schema rejections remain enforced
      await expect(
        repos.entries.create(
          makeEntry(col.id, { status: "visited" as unknown as "not_visited" })
        )
      ).rejects.toThrow();
      await expect(
        repos.places.create({
          ...makePlace(),
          checkinRadiusMeters: 150
        } as unknown as ReturnType<typeof makePlace>)
      ).rejects.toThrow();
      await expect(
        repos.media.create(makeMedia({ storageKey: "/var/mobile/photo.jpg" }))
      ).rejects.toThrow();
    } finally {
      await repos.close();
      expect(plugin.close).toHaveBeenCalledTimes(1);
      expect(plugin.closeConnection).toHaveBeenCalledTimes(1);
    }
  });

  it("rolls back outer transactions and nested savepoints cleanly on error", async () => {
    const { plugin } = createMockCapacitorSqlitePlugin();
    const repos = createCapacitorSqliteRepositories({ plugin });

    try {
      await repos.initialize();
      const col = await repos.collections.create(makeCollection());

      // Outer transaction rollback
      await expect(
        repos.runTransaction(async () => {
          await repos.entries.create(makeEntry(col.id, { title: "應回滾" }));
          throw new Error("boom-outer");
        })
      ).rejects.toThrow("boom-outer");
      expect(plugin.rollbackTransaction).toHaveBeenCalled();
      expect(await repos.entries.listByCollection(col.id)).toHaveLength(0);

      // Nested savepoint rollback preserves outer row while discarding inner failure
      await repos.runTransaction(async () => {
        await repos.entries.create(makeEntry(col.id, { title: "外層保留" }));
        await expect(
          repos.runTransaction(async () => {
            await repos.entries.create(makeEntry(col.id, { title: "內層回滾" }));
            throw new Error("boom-inner");
          })
        ).rejects.toThrow("boom-inner");
      });

      const remaining = await repos.entries.listByCollection(col.id);
      expect(remaining.map((e) => e.title)).toEqual(["外層保留"]);
    } finally {
      await repos.close();
    }
  });

  it("never calls isConnection (not a native method) and tolerates an already-existing native connection", async () => {
    const { plugin } = createMockCapacitorSqlitePlugin();
    // Capacitor's plugin proxy exposes every property as a function; on Android the
    // native side throws for methods it does not implement, such as isConnection.
    const proxyLike = {
      ...plugin,
      isConnection: vi.fn(async () => {
        throw new Error("'CapacitorSQLite.isConnection()' is not implemented on android");
      })
    } as CapacitorSqlitePluginLike;

    // Connection left over from a previous session in the native layer.
    await plugin.createConnection({ database: CAPACITOR_SQLITE_DB_NAME });

    const repos = createCapacitorSqliteRepositories({ plugin: proxyLike });
    try {
      await repos.initialize();
      expect(await repos.getSchemaVersion()).toBe(SCHEMA_VERSION);
      expect(
        (proxyLike as unknown as { isConnection: ReturnType<typeof vi.fn> })
          .isConnection
      ).not.toHaveBeenCalled();
    } finally {
      await repos.close();
    }
  });

  it("rethrows createConnection errors that are not 'already exists'", async () => {
    const { plugin } = createMockCapacitorSqlitePlugin();
    plugin.createConnection = vi.fn(async () => {
      throw new Error("CreateConnection: disk I/O error");
    });
    const repos = createCapacitorSqliteRepositories({ plugin });
    await expect(repos.initialize()).rejects.toThrow("disk I/O error");
  });
});
