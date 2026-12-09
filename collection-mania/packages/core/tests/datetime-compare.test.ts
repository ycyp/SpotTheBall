import { describe, expect, it } from "vitest";
import { compareIsoDateTimes } from "../src/index.js";

describe("compareIsoDateTimes", () => {
  it("orders different instants in the same timezone and returns 0 for identical timestamps", () => {
    const earlier = "2026-10-01T11:59:59.000Z";
    const later = "2026-10-01T12:00:00.000Z";

    expect(compareIsoDateTimes(earlier, later)).toBeLessThan(0);
    expect(compareIsoDateTimes(later, earlier)).toBeGreaterThan(0);
    expect(compareIsoDateTimes(later, later)).toBe(0);
  });

  it("returns 0 for the same instant expressed with different UTC offsets or millisecond precision", () => {
    const utcWithMs = "2026-10-01T12:00:00.000Z";
    const utcNoMs = "2026-10-01T12:00:00Z";
    const plusNine = "2026-10-01T21:00:00+09:00";
    const minusTwo = "2026-10-01T10:00:00-02:00";

    expect(compareIsoDateTimes(utcWithMs, plusNine)).toBe(0);
    expect(compareIsoDateTimes(plusNine, utcWithMs)).toBe(0);
    expect(compareIsoDateTimes(utcWithMs, minusTwo)).toBe(0);
    expect(compareIsoDateTimes(minusTwo, utcWithMs)).toBe(0);
    expect(compareIsoDateTimes(plusNine, minusTwo)).toBe(0);
    expect(compareIsoDateTimes(utcWithMs, utcNoMs)).toBe(0);
  });

  it("compares actual instants when UTC offsets invert lexicographical order", () => {
    const baseUtc = "2026-10-01T12:00:00.000Z";
    // 19:00+09:00 is 10:00Z (earlier than 12:00Z even though string "19" > "12")
    const earlierInstantLargerString = "2026-10-01T19:00:00+09:00";
    // 11:00-02:00 is 13:00Z (later than 12:00Z even though string "11" < "12")
    const laterInstantSmallerString = "2026-10-01T11:00:00-02:00";
    // Next calendar date in +09:00 (2026-10-02T01:00+09:00 = 2026-10-01T16:00Z) vs 18:00Z
    const nextDateEarlierInstant = "2026-10-02T01:00:00+09:00";
    const prevDateLaterInstant = "2026-10-01T18:00:00.000Z";

    expect(earlierInstantLargerString > baseUtc).toBe(true);
    expect(
      compareIsoDateTimes(earlierInstantLargerString, baseUtc)
    ).toBeLessThan(0);

    expect(laterInstantSmallerString < baseUtc).toBe(true);
    expect(
      compareIsoDateTimes(laterInstantSmallerString, baseUtc)
    ).toBeGreaterThan(0);

    expect(nextDateEarlierInstant > prevDateLaterInstant).toBe(true);
    expect(
      compareIsoDateTimes(nextDateEarlierInstant, prevDateLaterInstant)
    ).toBeLessThan(0);
  });

  it("distinguishes timestamps that differ by a single millisecond", () => {
    const t0 = "2026-10-01T12:00:00.000Z";
    const t1 = "2026-10-01T12:00:00.001Z";

    expect(compareIsoDateTimes(t1, t0)).toBeGreaterThan(0);
    expect(compareIsoDateTimes(t0, t1)).toBeLessThan(0);
  });

  it("is antisymmetric across valid instants, equal instants, and unparseable fallbacks", () => {
    const distinctPairs: ReadonlyArray<readonly [string, string]> = [
      ["2026-10-01T11:00:00.000Z", "2026-10-01T12:00:00.000Z"],
      ["2026-10-01T19:00:00+09:00", "2026-10-01T12:00:00.000Z"],
      ["2026-10-01T11:00:00-02:00", "2026-10-01T12:00:00.000Z"],
      ["2026-10-01T12:00:00.000Z", "2026-10-01T12:00:00.001Z"],
      ["2026-10-01T12:00:00.000Z", "not-a-date"],
      ["invalid-alpha", "invalid-beta"]
    ];

    for (const [a, b] of distinctPairs) {
      const ab = compareIsoDateTimes(a, b);
      const ba = compareIsoDateTimes(b, a);
      expect(ab).not.toBe(0);
      expect(Math.sign(ab)).toBe(-Math.sign(ba));
    }

    const equalPairs: ReadonlyArray<readonly [string, string]> = [
      ["2026-10-01T12:00:00.000Z", "2026-10-01T21:00:00+09:00"],
      ["2026-10-01T12:00:00.000Z", "2026-10-01T10:00:00-02:00"],
      ["not-a-date", "not-a-date"]
    ];

    for (const [a, b] of equalPairs) {
      expect(compareIsoDateTimes(a, b)).toBe(0);
      expect(compareIsoDateTimes(b, a)).toBe(0);
    }
  });

  it("falls back to lexicographical comparison without throwing when one side is unparseable", () => {
    const valid = "2026-10-01T12:00:00.000Z";
    const unparseableAfter = "not-a-date"; // '2' < 'n'
    const unparseableBefore = ""; // '' < '2'

    expect(() => compareIsoDateTimes(valid, unparseableAfter)).not.toThrow();
    expect(compareIsoDateTimes(valid, unparseableAfter)).toBe(-1);
    expect(compareIsoDateTimes(unparseableAfter, valid)).toBe(1);

    expect(() => compareIsoDateTimes(unparseableBefore, valid)).not.toThrow();
    expect(compareIsoDateTimes(unparseableBefore, valid)).toBe(-1);
    expect(compareIsoDateTimes(valid, unparseableBefore)).toBe(1);
  });

  it("falls back to lexicographical comparison when both sides are unparseable and returns 0 when equal", () => {
    expect(compareIsoDateTimes("invalid-alpha", "invalid-beta")).toBe(-1);
    expect(compareIsoDateTimes("invalid-beta", "invalid-alpha")).toBe(1);
    expect(compareIsoDateTimes("not-a-date", "not-a-date")).toBe(0);
    expect(compareIsoDateTimes("", "")).toBe(0);
  });
});
