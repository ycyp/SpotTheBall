import { describe, expect, it } from "vitest";
import type { Repositories } from "../src/index.js";
import { sortVisitsByVisitedAtAsc } from "../src/visit-order.js";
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

// Same instant written two ways. String order puts SAME_INSTANT_Z first, so the
// ids are chosen the other way round (…0001 carries the +09:00 form): only an
// id tie-break on the parsed instant produces [ID_LOW, ID_HIGH] on both paths.
const SAME_INSTANT_Z = "2026-10-01T12:00:00.000Z";
const SAME_INSTANT_PLUS9 = "2026-10-01T21:00:00+09:00";
const ID_LOW = "0199a000-0000-7000-8000-000000000001";
const ID_HIGH = "0199a000-0000-7000-8000-000000000002";

async function expectSameInstantTieBreakById(repos: Repositories): Promise<void> {
  const collection = await repos.collections.create(makeCollection());
  const entry = await repos.entries.create(makeEntry(collection.id));
  // Insert the higher id first, so insertion order matches neither expectation
  const high = await repos.visits.create(
    makeVisit(entry.id, { id: ID_HIGH, visitedAt: SAME_INSTANT_Z })
  );
  const low = await repos.visits.create(
    makeVisit(entry.id, { id: ID_LOW, visitedAt: SAME_INSTANT_PLUS9 })
  );

  const expected = [low.id, high.id];
  expect((await repos.visits.listByEntry(entry.id)).map((v) => v.id)).toEqual(
    expected
  );
  expect(
    (await repos.visits.listActiveByEntry(entry.id)).map((v) => v.id)
  ).toEqual(expected);
  expect(
    (
      await repos.visits.listByEntry(entry.id, { includeDeleted: true })
    ).map((v) => v.id)
  ).toEqual(expected);

  // Stored values are not normalised
  expect(
    (await repos.visits.listByEntry(entry.id)).map((v) => v.visitedAt)
  ).toEqual([SAME_INSTANT_PLUS9, SAME_INSTANT_Z]);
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

  it("Dexie listByEntry / listActiveByEntry break same-instant ties by id", async () => {
    const repos = await createTestRepos();
    try {
      await expectSameInstantTieBreakById(repos);
    } finally {
      await repos.close();
    }
  });

  it("SQLite listByEntry / listActiveByEntry break same-instant ties by id", async () => {
    const repos = createSqliteRepositories({ filename: ":memory:" });
    try {
      await repos.initialize();
      await expectSameInstantTieBreakById(repos);
    } finally {
      await repos.close();
    }
  });
});

describe("sortVisitsByVisitedAtAsc (shared helper)", () => {
  const high = { id: ID_HIGH, visitedAt: SAME_INSTANT_Z };
  const low = { id: ID_LOW, visitedAt: SAME_INSTANT_PLUS9 };

  it("returns same-instant Visits in id order whatever the input order", () => {
    expect(sortVisitsByVisitedAtAsc([high, low]).map((v) => v.id)).toEqual([
      ID_LOW,
      ID_HIGH
    ]);
    expect(sortVisitsByVisitedAtAsc([low, high]).map((v) => v.id)).toEqual([
      ID_LOW,
      ID_HIGH
    ]);
  });
});