import { storageKeySchema } from "@collection-mania/core";
import { toUint8Array, type BinaryInput } from "./hash.js";

export const BLOB_STORE_DB_NAME = "collectbox-blobs";
export const BLOB_STORE_OBJECT_STORE = "blobs";

export interface BlobStore {
  put(
    storageKey: string,
    data: BinaryInput,
    mimeType?: string
  ): Promise<void>;
  get(storageKey: string): Promise<Blob | undefined>;
  has(storageKey: string): Promise<boolean>;
  delete(storageKey: string): Promise<boolean>;
  listKeys(): Promise<string[]>;
  clear(): Promise<void>;
  close?(): Promise<void>;
}

interface StoredBlobRecord {
  storageKey: string;
  bytes: Uint8Array;
  mimeType: string;
  sizeBytes: number;
}

function normalizeMimeType(data: BinaryInput, explicitMimeType?: string): string {
  if (explicitMimeType && explicitMimeType.trim().length > 0) {
    return explicitMimeType.trim().toLowerCase();
  }
  if (data instanceof Blob && data.type) {
    return data.type.toLowerCase();
  }
  return "application/octet-stream";
}

function recordToBlob(record: StoredBlobRecord): Blob {
  const copy = new Uint8Array(record.bytes.byteLength);
  copy.set(record.bytes);
  return new Blob([copy], { type: record.mimeType });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () =>
      reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

export interface IndexedDbBlobStoreOptions {
  databaseName?: string;
  storeName?: string;
  indexedDB?: IDBFactory;
}

/**
 * Web BlobStore backed by a dedicated IndexedDB database (`collectbox-blobs`),
 * completely separate from Dexie business tables (DATABASE_SCHEMA.md §4).
 */
export class IndexedDbBlobStore implements BlobStore {
  readonly databaseName: string;
  readonly storeName: string;
  private readonly idbFactory: IDBFactory;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(options: IndexedDbBlobStoreOptions = {}) {
    this.databaseName = options.databaseName ?? BLOB_STORE_DB_NAME;
    this.storeName = options.storeName ?? BLOB_STORE_OBJECT_STORE;
    const factory = options.indexedDB ?? globalThis.indexedDB;
    if (!factory) {
      throw new Error("IndexedDB is not available in this environment");
    }
    this.idbFactory = factory;
  }

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = this.idbFactory.open(this.databaseName, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName, { keyPath: "storageKey" });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () =>
          reject(
            request.error ??
              new Error(`Failed to open BlobStore IndexedDB '${this.databaseName}'`)
          );
      });
    }
    return this.dbPromise;
  }

  async put(
    storageKey: string,
    data: BinaryInput,
    mimeType?: string
  ): Promise<void> {
    const validKey = storageKeySchema.parse(storageKey);
    const bytes = await toUint8Array(data);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);

    const record: StoredBlobRecord = {
      storageKey: validKey,
      bytes: copy,
      mimeType: normalizeMimeType(data, mimeType),
      sizeBytes: copy.byteLength
    };

    const db = await this.open();
    const tx = db.transaction(this.storeName, "readwrite");
    tx.objectStore(this.storeName).put(record);
    await transactionDone(tx);
  }

  async get(storageKey: string): Promise<Blob | undefined> {
    const validKey = storageKeySchema.parse(storageKey);
    const db = await this.open();
    const tx = db.transaction(this.storeName, "readonly");
    const record = await requestToPromise<StoredBlobRecord | undefined>(
      tx.objectStore(this.storeName).get(validKey)
    );
    await transactionDone(tx);
    return record ? recordToBlob(record) : undefined;
  }

  async has(storageKey: string): Promise<boolean> {
    const validKey = storageKeySchema.parse(storageKey);
    const db = await this.open();
    const tx = db.transaction(this.storeName, "readonly");
    const count = await requestToPromise<number>(
      tx.objectStore(this.storeName).count(validKey)
    );
    await transactionDone(tx);
    return count > 0;
  }

  async delete(storageKey: string): Promise<boolean> {
    const validKey = storageKeySchema.parse(storageKey);
    const db = await this.open();
    const tx = db.transaction(this.storeName, "readwrite");
    const store = tx.objectStore(this.storeName);
    const count = await requestToPromise<number>(store.count(validKey));
    if (count > 0) {
      store.delete(validKey);
    }
    await transactionDone(tx);
    return count > 0;
  }

  async listKeys(): Promise<string[]> {
    const db = await this.open();
    const tx = db.transaction(this.storeName, "readonly");
    const keys = await requestToPromise<IDBValidKey[]>(
      tx.objectStore(this.storeName).getAllKeys()
    );
    await transactionDone(tx);
    return keys.map(String).sort();
  }

  async clear(): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(this.storeName, "readwrite");
    tx.objectStore(this.storeName).clear();
    await transactionDone(tx);
  }

  async close(): Promise<void> {
    if (this.dbPromise) {
      const db = await this.dbPromise;
      db.close();
      this.dbPromise = null;
    }
  }
}

/**
 * In-memory BlobStore with identical storageKey validation for lightweight tests.
 */
export class InMemoryBlobStore implements BlobStore {
  private readonly records = new Map<string, StoredBlobRecord>();

  async put(
    storageKey: string,
    data: BinaryInput,
    mimeType?: string
  ): Promise<void> {
    const validKey = storageKeySchema.parse(storageKey);
    const bytes = await toUint8Array(data);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);

    this.records.set(validKey, {
      storageKey: validKey,
      bytes: copy,
      mimeType: normalizeMimeType(data, mimeType),
      sizeBytes: copy.byteLength
    });
  }

  async get(storageKey: string): Promise<Blob | undefined> {
    const validKey = storageKeySchema.parse(storageKey);
    const record = this.records.get(validKey);
    return record ? recordToBlob(record) : undefined;
  }

  async has(storageKey: string): Promise<boolean> {
    const validKey = storageKeySchema.parse(storageKey);
    return this.records.has(validKey);
  }

  async delete(storageKey: string): Promise<boolean> {
    const validKey = storageKeySchema.parse(storageKey);
    return this.records.delete(validKey);
  }

  async listKeys(): Promise<string[]> {
    return [...this.records.keys()].sort();
  }

  async clear(): Promise<void> {
    this.records.clear();
  }
}
