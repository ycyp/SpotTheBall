import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { createId } from "@collection-mania/core";
import {
  createDexieRepositories,
  type DexieRepositories
} from "@collection-mania/database";
import {
  IndexedDbBlobStore,
  createMediaService,
  type MediaService
} from "@collection-mania/media";
import { createUseCases, type UseCases } from "../src/index.js";

export const FIXED_NOW = "2026-11-27T00:00:00.000Z";
export const SAMPLE_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01
]);

export interface TestUseCasesEnv {
  useCases: UseCases;
  repos: DexieRepositories;
  blobStore: IndexedDbBlobStore;
  mediaService: MediaService;
  cleanup: () => Promise<void>;
}

export async function setupUseCasesEnv(): Promise<TestUseCasesEnv> {
  const idb = new IDBFactory();
  const repos = createDexieRepositories({
    databaseName: `collectbox-${createId()}`,
    indexedDB: idb,
    IDBKeyRange
  });
  await repos.initialize();

  const blobStore = new IndexedDbBlobStore({
    databaseName: `collectbox-blobs-${createId()}`,
    indexedDB: idb
  });

  const mediaService = createMediaService({ repos, blobStore });
  const useCases = createUseCases({ repos, mediaService });

  return {
    useCases,
    repos,
    blobStore,
    mediaService,
    async cleanup() {
      await blobStore.close();
      await repos.close();
    }
  };
}
