import { describe, expect, it } from "vitest";
import type { Repositories } from "../src/index.js";
import { createSqliteRepositories } from "../src/sqlite/index.js";
import {
  createTestRepos,
  makeCollection,
  makeEntry,
  makeVisit
} from "./helpers.js";

// Wall-clock strings sort the opposite way from the real instants:
//   "…T19:00:00+09:00" = 10:00Z (earliest), "…T12:00:00.000Z" = 12:00Z,
//   "…T11:00:00-02:00" = 13:00Z (latest)
const EARLIEST = "2026-10-01T19:00:00+09:00";
const MIDDLE = "2026-10-01T12:00:00.000Z";
const LATEST = "2026-10-01T11:00:00-02:00";
const DELETED_AT = "2026-11-27T01:00:00.000Z";

async function expectInstantOrder(repos: Repositories): Promise<void> {
  const collection = await repos.collections.create(makeCollection());
  const entry = await repos.entries.create(makeEntry(collection.id));
  // Insert in an order that matches neither the string nor the instant order
  const middle = await repos.visits.create(
    makeVisit(entry.id, { visitedAt: MIDDLE })
  );
  const earliest = await repos.visits.create(
    makeVisit(entry.id, { visitedAt: EARLIEST, timezone: "Asia/Tokyo" })
  );
  const latest = await repos.visits.create(
    makeVisit(entry.id, { visitedAt: LATEST })
  );

  const expected = [earliest.id, middle.id, latest.id];
  expect((await repos.visits.listByEntry(entry.id)).map((v) => v.id)).toEqual(
    expected
  );
  expect(
    (await repos.visits.listActiveByEntry(entry.id)).map((v) => v.id)
  ).toEqual(expected);

  // Stored values are not normalised; only the order changes
  expect(
    (await repos.visits.listByEntry(entry.id)).map((v) => v.visitedAt)
  ).toEqual([EARLIEST, MIDDLE, LATEST]);

  // includeDeleted keeps the same instant ordering; active list drops the deleted one
  expect(await repos.visits.softDelete(middle.id, DELETED_AT)).toBe(true);
  expect(
    (
      await repos.visits.listByEntry(entry.id, { includeDeleted: true })
    ).map((v) => v.id)
  ).toEqual(expected);
  expect(
    (await repos.visits.listActiveByEntry(entry.id)).map((v) => v.id)
  ).toEqual([earliest.id, latest.id]);
}

describe("Visit ordering by instant (visitedAt with mixed UTC offsets)", () => {
  it("Dexie listByEntry / listActiveByEntry order oldest first by instant", async () => {
    const repos = await createTestRepos();
    try {
      await expectInstantOrder(repos);
    } finally {
      await repos.close();
    }
  });

  it("SQLite listByEntry / listActiveByEntry order oldest first by instant", async () => {
    const repos = createSqliteRepositories({ filename: ":memory:" });
    try {
      await repos.initialize();
      await expectInstantOrder(repos);
    } finally {
      await repos.close();
    }
  });
});
