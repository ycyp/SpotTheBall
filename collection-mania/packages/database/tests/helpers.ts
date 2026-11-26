import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import {
  createId,
  type Collection,
  type CollectionEntry,
  type EntryMedia,
  type Media,
  type Place,
  type Visit,
  type VisitMedia
} from "@collection-mania/core";
import {
  createDexieRepositories,
  type DexieRepositories
} from "../src/index.js";

export const FIXED_NOW = "2026-11-27T00:00:00.000Z";

export async function createTestRepos(
  databaseName = `collectbox-test-${createId()}`
): Promise<DexieRepositories> {
  const repos = createDexieRepositories({
    databaseName,
    indexedDB: new IDBFactory(),
    IDBKeyRange
  });
  await repos.initialize();
  return repos;
}

export function makeCollection(
  overrides: Partial<Collection> = {}
): Collection {
  return {
    id: createId(),
    name: "日本百名城",
    collectionType: "curated",
    completionStatuses: ["visited", "collected"],
    visibility: "private",
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides
  };
}

export function makePlace(overrides: Partial<Place> = {}): Place {
  return {
    id: createId(),
    name: "松江城",
    countryCode: "JP",
    latitude: 35.4751,
    longitude: 133.0507,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides
  };
}

export function makeEntry(
  collectionId: string,
  overrides: Partial<CollectionEntry> = {}
): CollectionEntry {
  return {
    id: createId(),
    collectionId,
    title: "松江城",
    status: "not_visited",
    sortOrder: 0,
    isUserModified: false,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides
  };
}

export function makeVisit(
  entryId: string,
  overrides: Partial<Visit> = {}
): Visit {
  return {
    id: createId(),
    entryId,
    visitedAt: FIXED_NOW,
    checkinMethod: "manual",
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides
  };
}

export function makeMedia(overrides: Partial<Media> = {}): Media {
  const id = overrides.id ?? createId();
  return {
    id,
    kind: "photo",
    mimeType: "image/jpeg",
    storageKey: `${id}.jpg`,
    sizeBytes: 204800,
    sha256: "a".repeat(64),
    width: 1600,
    height: 1200,
    exifStripped: true,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides
  };
}

export function makeEntryMedia(
  entryId: string,
  mediaId: string,
  overrides: Partial<EntryMedia> = {}
): EntryMedia {
  return {
    id: createId(),
    entryId,
    mediaId,
    sortOrder: 0,
    isCover: false,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides
  };
}

export function makeVisitMedia(
  visitId: string,
  mediaId: string,
  overrides: Partial<VisitMedia> = {}
): VisitMedia {
  return {
    id: createId(),
    visitId,
    mediaId,
    sortOrder: 0,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides
  };
}
