import { describe, expect, it } from "vitest";
import { createId, isUuidV7 } from "../src/index.js";

describe("UUIDv7 id generator", () => {
  it("generates valid RFC 9562 UUIDv7 strings", () => {
    const id = createId();
    expect(isUuidV7(id)).toBe(true);
    expect(id.split("-")[2]?.startsWith("7")).toBe(true);
  });

  it("generates unique, lexicographically non-decreasing IDs", () => {
    const ids = Array.from({ length: 50 }, () => createId());
    expect(new Set(ids).size).toBe(50);

    const sorted = [...ids].sort();
    expect(ids).toEqual(sorted);
  });

  it("rejects non-v7 UUIDs and invalid strings", () => {
    // UUIDv4 (version nibble = 4)
    expect(isUuidV7("550e8400-e29b-41d4-a716-446655440000")).toBe(false);
    // Invalid variant nibble (0 instead of 8/9/a/b)
    expect(isUuidV7("01936b8e-7c00-7000-0000-000000000000")).toBe(false);
    expect(isUuidV7("not-a-uuid")).toBe(false);
    expect(isUuidV7("")).toBe(false);
  });
});
