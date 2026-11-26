import {
  APP_SETTINGS_ID,
  DEFAULT_ACCURACY_METERS,
  DEFAULT_CHECKIN_RADIUS_METERS,
  DEFAULT_UI_LOCALE,
  SCHEMA_VERSION,
  createId,
  type AppSettings,
  type CollectionEntry,
  type Visit
} from "../src/index.js";

export const FIXED_NOW = "2026-11-27T00:00:00.000Z";

export function makeEntry(
  overrides: Partial<CollectionEntry> = {}
): CollectionEntry {
  return {
    id: createId(),
    collectionId: createId(),
    title: "松江城",
    status: "not_visited",
    sortOrder: 0,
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

export function makeSettings(
  overrides: Partial<AppSettings> = {}
): AppSettings {
  return {
    id: APP_SETTINGS_ID,
    schemaVersion: SCHEMA_VERSION,
    defaultCheckinRadiusMeters: DEFAULT_CHECKIN_RADIUS_METERS,
    defaultAccuracyMeters: DEFAULT_ACCURACY_METERS,
    uiLocale: DEFAULT_UI_LOCALE,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides
  };
}
