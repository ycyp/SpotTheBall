import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createId } from "@collection-mania/core";
import {
  BLOB_STORE_DB_NAME,
  BLOB_STORE_OBJECT_STORE,
  InMemoryBlobStore,
  IndexedDbBlobStore,
  computeSha256,
  toUint8Array,
  type BlobStore
} from "../src/index.js";

function runBlobStoreContractTests(
  label: string,
  createStore: () => BlobStore
): void {
  describe(`${label} contract`, () => {
    it("supports put, get, has, listKeys, delete, and clear with byte-for-byte fidelity", async () => {
      const store = createStore();
      const keyA = `${createId()}.jpg`;
      const keyB = `${createId()}.png`;
      const payloadA = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
      const payloadB = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 8, 7]);

      expect(await store.has(keyA)).toBe(false);
      expect(await store.get(keyA)).toBeUndefined();

      await store.put(keyA, payloadA, "image/jpeg");
      await store.put(keyB, new Blob([payloadB], { type: "image/png" }));

      expect(await store.has(keyA)).toBe(true);
      expect(await store.listKeys()).toEqual([keyA, keyB].sort());

      const blobA = await store.get(keyA);
      expect(blobA).toBeDefined();
      expect(blobA?.type).toBe("image/jpeg");
      expect(blobA?.size).toBe(payloadA.byteLength);
      expect(Array.from(await toUint8Array(blobA!))).toEqual(
        Array.from(payloadA)
      );
      expect(await computeSha256(blobA!)).toBe(await computeSha256(payloadA));

      const blobB = await store.get(keyB);
      expect(blobB?.type).toBe("image/png");
      expect(Array.from(await toUint8Array(blobB!))).toEqual(
        Array.from(payloadB)
      );

      expect(await store.delete(keyA)).toBe(true);
      expect(await store.delete(keyA)).toBe(false);
      expect(await store.has(keyA)).toBe(false);
      expect(await store.get(keyA)).toBeUndefined();

      await store.clear();
      expect(await store.listKeys()).toEqual([]);

      await store.close?.();
    });

    it("rejects absolute device paths and traversal keys", async () => {
      const store = createStore();
      const payload = new Uint8Array([1, 2, 3]);
      const badKeys = [
        "/var/mobile/Containers/photo.jpg",
        "C:\\Users\\ChengYen\\photo.jpg",
        "file:///tmp/photo.jpg",
        "../outside.jpg",
        "nested\\photo.jpg",
        ""
      ];

      for (const badKey of badKeys) {
        await expect(store.put(badKey, payload, "image/jpeg")).rejects.toThrow();
        await expect(store.get(badKey)).rejects.toThrow();
        await expect(store.has(badKey)).rejects.toThrow();
        await expect(store.delete(badKey)).rejects.toThrow();
      }

      await store.close?.();
    });
  });
}

runBlobStoreContractTests("IndexedDbBlobStore", () => {
  return new IndexedDbBlobStore({
    databaseName: `${BLOB_STORE_DB_NAME}-${createId()}`,
    indexedDB: new IDBFactory()
  });
});

runBlobStoreContractTests("InMemoryBlobStore", () => new InMemoryBlobStore());

describe("IndexedDbBlobStore configuration", () => {
  it("uses dedicated IndexedDB database name separate from Dexie 'collectbox'", () => {
    const store = new IndexedDbBlobStore({
      indexedDB: new IDBFactory()
    });
    expect(store.databaseName).toBe("collectbox-blobs");
    expect(store.storeName).toBe(BLOB_STORE_OBJECT_STORE);
  });
});
