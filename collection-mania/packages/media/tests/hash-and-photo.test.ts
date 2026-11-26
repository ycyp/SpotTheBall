import { describe, expect, it } from "vitest";
import { createId } from "@collection-mania/core";
import {
  assertPhase1Photo,
  buildPhotoStorageKey,
  computeSha256,
  verifySha256
} from "../src/index.js";

describe("SHA-256 hashing & Phase 1 photo validation", () => {
  it("computes standard SHA-256 digests consistently across Uint8Array, ArrayBuffer, and Blob", async () => {
    const emptyHash =
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const helloHash =
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

    const helloBytes = new TextEncoder().encode("hello");
    const helloBlob = new Blob([helloBytes], { type: "image/jpeg" });

    expect(await computeSha256(new Uint8Array(0))).toBe(emptyHash);
    expect(await computeSha256(helloBytes)).toBe(helloHash);
    expect(await computeSha256(helloBytes.buffer)).toBe(helloHash);
    expect(await computeSha256(helloBlob)).toBe(helloHash);

    expect(await verifySha256(helloBlob, helloHash)).toBe(true);
    expect(await verifySha256(helloBlob, helloHash.toUpperCase())).toBe(true);
    expect(await verifySha256(new Uint8Array([1, 2, 3]), helloHash)).toBe(false);
  });

  it("accepts Phase 1 photo kinds/MIME types and rejects video/other", () => {
    expect(assertPhase1Photo("photo", "image/jpeg")).toBe("photo");
    expect(assertPhase1Photo(undefined, "image/png")).toBe("photo");
    expect(assertPhase1Photo("photo", "image/webp")).toBe("photo");

    expect(() => assertPhase1Photo("video", "video/mp4")).toThrow(/photo/i);
    expect(() => assertPhase1Photo("video", "image/jpeg")).toThrow(/photo/i);
    expect(() => assertPhase1Photo("other", "image/jpeg")).toThrow(/photo/i);
    expect(() => assertPhase1Photo("photo", "video/mp4")).toThrow(
      /Unsupported photo MIME/i
    );
    expect(() => assertPhase1Photo("photo", "application/pdf")).toThrow(
      /Unsupported photo MIME/i
    );
  });

  it("builds relative storageKey matching `${media.id}.jpg` convention", () => {
    const id = createId();
    expect(buildPhotoStorageKey(id)).toBe(`${id}.jpg`);
    expect(buildPhotoStorageKey(id, "image/jpeg")).toBe(`${id}.jpg`);
    expect(buildPhotoStorageKey(id, "image/png")).toBe(`${id}.png`);
    expect(buildPhotoStorageKey(id, "image/webp")).toBe(`${id}.webp`);
    expect(() => buildPhotoStorageKey(id, "video/mp4")).toThrow();
  });
});
