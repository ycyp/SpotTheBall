import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  APP_SETTINGS_ID,
  DEFAULT_ACCURACY_METERS,
  DEFAULT_CHECKIN_RADIUS_METERS,
  DEFAULT_UI_LOCALE,
  SCHEMA_VERSION,
  createId
} from "@collection-mania/core";
import { checkBackupSchemaCompatibility } from "../src/index.js";
import {
  SQLITE_TABLE_NAMES,
  createSqliteRepositories
} from "../src/sqlite/index.js";
import {
  FIXED_NOW,
  makeCollection,
  makeEntry,
  makeEntryMedia,
  makeMedia,
  makePlace,
  makeVisit,
  makeVisitMedia
} from "./helpers.js";

describe("SqliteRepositories (better-sqlite3, DATABASE_SCHEMA.md §3)", () => {
  it("creates all 22 v1 tables (incl. Phase 4/5 empty tables), enables PRAGMA foreign_keys=ON, and initializes idempotently", async () => {
    const repos = createSqliteRepositories({ filename: ":memory:" });
    try {
      await repos.initialize();
      await repos.initialize(); // idempotent

      const fk = repos.db.pragma("foreign_keys", { simple: true });
      expect(fk).toBe(1);

      const tables = (
        repos.db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
          )
          .all() as Array<{ name: string }>
      )
        .map((r) => r.name)
        .sort();

      expect(tables).toEqual([...SQLITE_TABLE_NAMES].sort());
      expect(tables).toHaveLength(22);
      expect(tables).toContain("achievements");
      expect(tables).toContain("collection_shares");
      expect(tables).toContain("app_devices");
      expect(tables).toContain("sync_operations");

      expect(await repos.getSchemaVersion()).toBe(SCHEMA_VERSION);

      const settings = await repos.settings.get();
      expect(settings.id).toBe(APP_SETTINGS_ID);
      expect(settings.schemaVersion).toBe(SCHEMA_VERSION);
      expect(settings.defaultCheckinRadiusMeters).toBe(
        DEFAULT_CHECKIN_RADIUS_METERS
      );
      expect(settings.defaultAccuracyMeters).toBe(DEFAULT_ACCURACY_METERS);
      expect(settings.uiLocale).toBe(DEFAULT_UI_LOCALE);

      // Refuses downgrade if schema_migrations has newer version
      repos.db
        .prepare(
          "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)"
        )
        .run(2, FIXED_NOW);
      await expect(repos.runMigrations()).rejects.toThrow(/newer|downgrade/i);
    } finally {
      await repos.close();
    }
  });

  it("stores booleans as 0/1 and JSON fields as TEXT in SQLite while exposing Domain types", async () => {
    const repos = createSqliteRepositories({ filename: ":memory:" });
    try {
      await repos.initialize();
      const col = await repos.collections.create(
        makeCollection({ completionStatuses: ["visited", "collected"] })
      );
      const entry = await repos.entries.create(
        makeEntry(col.id, {
          isUserModified: true,
          attributes: { prefecture: "Shimane" },
          userModifiedFields: ["title"]
        })
      );
      const media = await repos.media.create(makeMedia({ exifStripped: true }));
      const link = await repos.entryMedia.link(
        makeEntryMedia(entry.id, media.id, { isCover: true })
      );

      // Domain I/O
      expect(col.completionStatuses).toEqual(["visited", "collected"]);
      expect(entry.isUserModified).toBe(true);
      expect(entry.attributes).toEqual({ prefecture: "Shimane" });
      expect(entry.userModifiedFields).toEqual(["title"]);
      expect(media.exifStripped).toBe(true);
      expect(link.isCover).toBe(true);

      // Underlying SQLite storage format
      const rawCol = repos.db
        .prepare("SELECT completion_statuses FROM collections WHERE id = ?")
        .get(col.id) as { completion_statuses: string };
      expect(rawCol.completion_statuses).toBe('["visited","collected"]');

      const rawEntry = repos.db
        .prepare(
          "SELECT is_user_modified, attributes, user_modified_fields FROM collection_entries WHERE id = ?"
        )
        .get(entry.id) as {
        is_user_modified: number;
        attributes: string;
        user_modified_fields: string;
      };
      expect(rawEntry.is_user_modified).toBe(1);
      expect(rawEntry.attributes).toBe('{"prefecture":"Shimane"}');
      expect(rawEntry.user_modified_fields).toBe('["title"]');

      const rawMedia = repos.db
        .prepare("SELECT exif_stripped FROM media WHERE id = ?")
        .get(media.id) as { exif_stripped: number };
      expect(rawMedia.exif_stripped).toBe(1);

      const rawLink = repos.db
        .prepare("SELECT is_cover FROM entry_media WHERE id = ?")
        .get(link.id) as { is_cover: number };
      expect(rawLink.is_cover).toBe(1);
    } finally {
      await repos.close();
    }
  });

  it("supports soft delete, includeDeleted, derived visits, media ref counting, and softDeleteIfUnreferenced identically to Dexie", async () => {
    const repos = createSqliteRepositories({ filename: ":memory:" });
    try {
      await repos.initialize();
      const media = await repos.media.create(makeMedia());
      const col = await repos.collections.create(
        makeCollection({ coverMediaId: media.id })
      );
      const entry = await repos.entries.create(
        makeEntry(col.id, { status: "collected" })
      );
      const visit = await repos.visits.create(makeVisit(entry.id));

      expect(await repos.visits.isEntryVisited(entry.id)).toBe(true);
      const entryLink = await repos.entryMedia.link(
        makeEntryMedia(entry.id, media.id)
      );
      const visitLink = await repos.visitMedia.link(
        makeVisitMedia(visit.id, media.id)
      );

      // 3 active refs: entry_media + visit_media + collections.cover_media_id
      expect(await repos.media.countActiveRefs(media.id)).toEqual({
        total: 3,
        entryMedia: 1,
        visitMedia: 1,
        collectionCovers: 1
      });
      expect(await repos.media.softDeleteIfUnreferenced(media.id)).toEqual({
        deleted: false,
        remainingRefs: 3
      });

      // Soft-delete visit & visitMedia -> entry stays status="collected", isEntryVisited=false
      await repos.visitMedia.softDelete(visitLink.id, FIXED_NOW);
      await repos.visits.softDelete(visit.id, FIXED_NOW);
      expect(await repos.visits.isEntryVisited(entry.id)).toBe(false);
      expect((await repos.entries.getById(entry.id))?.status).toBe("collected");
      expect(await repos.visits.list()).toHaveLength(0);
      expect(await repos.visits.list({ includeDeleted: true })).toHaveLength(1);

      // Remove entryLink -> still 1 ref (collection cover)
      await repos.entryMedia.softDelete(entryLink.id, FIXED_NOW);
      expect(await repos.media.softDeleteIfUnreferenced(media.id)).toEqual({
        deleted: false,
        remainingRefs: 1
      });

      // Clear cover -> 0 refs -> soft-deletes media
      await repos.collections.update({
        ...col,
        coverMediaId: undefined,
        updatedAt: "2026-11-29T01:00:00.000Z"
      });
      expect(await repos.media.softDeleteIfUnreferenced(media.id)).toEqual({
        deleted: true,
        remainingRefs: 0
      });
      expect(await repos.media.getById(media.id)).toBeUndefined();
      expect(
        await repos.media.getById(media.id, { includeDeleted: true })
      ).toBeDefined();
    } finally {
      await repos.close();
    }
  });

  it("rejects status='visited', Place.checkinRadiusMeters, absolute storageKey, FK violations, and newer schemaVersion", async () => {
    const repos = createSqliteRepositories({ filename: ":memory:" });
    try {
      await repos.initialize();
      const col = await repos.collections.create(makeCollection());

      // Reject status="visited" at repository validation AND SQLite CHECK level
      await expect(
        repos.entries.create(
          makeEntry(col.id, { status: "visited" as unknown as "not_visited" })
        )
      ).rejects.toThrow();

      expect(() =>
        repos.db
          .prepare(
            `INSERT INTO collection_entries (id, collection_id, title, status, sort_order, is_user_modified, created_at, updated_at)
             VALUES (?, ?, 'bad', 'visited', 0, 0, ?, ?)`
          )
          .run(createId(), col.id, FIXED_NOW, FIXED_NOW)
      ).toThrow(/CHECK/i);

      // Reject Place.checkinRadiusMeters (radius belongs on CollectionEntry, not Place)
      await expect(
        repos.places.create({
          ...makePlace(),
          checkinRadiusMeters: 250
        } as unknown as ReturnType<typeof makePlace>)
      ).rejects.toThrow();

      // Reject device absolute paths in storageKey
      for (const badKey of [
        "C:\\Users\\ChengYen\\photo.jpg",
        "/var/mobile/photo.jpg",
        "file:///tmp/photo.jpg"
      ]) {
        await expect(
          repos.media.create(makeMedia({ storageKey: badKey }))
        ).rejects.toThrow();
      }

      // Reject FK violation (non-existent collection_id)
      await expect(
        repos.entries.create(makeEntry(createId()))
      ).rejects.toThrow(/FOREIGN KEY/i);

      // Compatibility check still rejects newer schemaVersion
      expect(checkBackupSchemaCompatibility(2, 1)).toEqual({
        compatible: false,
        appSchemaVersion: 1,
        backupSchemaVersion: 2,
        reason: "newer_schema_unsupported"
      });
    } finally {
      await repos.close();
    }
  });

  it("persists to a temp SQLite file on disk and rolls back failed transactions atomically", async () => {
    const dir = await mkdtemp(join(tmpdir(), "collectbox-sqlite-"));
    const dbFile = join(dir, "collectbox.sqlite");

    try {
      const repos1 = createSqliteRepositories({ filename: dbFile });
      await repos1.initialize();
      const col = await repos1.collections.create(
        makeCollection({ name: "檔案持久化清單" })
      );

      // Transaction rollback leaves zero partial rows
      await expect(
        repos1.runTransaction(async () => {
          await repos1.entries.create(makeEntry(col.id, { title: "應回滾項目" }));
          throw new Error("Simulated mid-tx failure");
        })
      ).rejects.toThrow("Simulated mid-tx failure");

      expect(await repos1.entries.listByCollection(col.id)).toHaveLength(0);
      await repos1.close();

      // Reopen same file -> persisted collection still present
      const repos2 = createSqliteRepositories({ filename: dbFile });
      expect((await repos2.collections.getById(col.id))?.name).toBe(
        "檔案持久化清單"
      );
      expect((await repos2.checkIntegrity()).ok).toBe(true);
      await repos2.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
