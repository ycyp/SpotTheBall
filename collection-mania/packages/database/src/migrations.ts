import {
  APP_SETTINGS_ID,
  DEFAULT_ACCURACY_METERS,
  DEFAULT_CHECKIN_RADIUS_METERS,
  DEFAULT_UI_LOCALE,
  SCHEMA_VERSION,
  type AppSettings,
  type ISODateTime
} from "@collection-mania/core";
import type { SchemaCompatibilityResult } from "./repositories.js";

export function createDefaultAppSettings(
  now: ISODateTime = new Date().toISOString()
): AppSettings {
  return {
    id: APP_SETTINGS_ID,
    schemaVersion: SCHEMA_VERSION,
    defaultCheckinRadiusMeters: DEFAULT_CHECKIN_RADIUS_METERS,
    defaultAccuracyMeters: DEFAULT_ACCURACY_METERS,
    uiLocale: DEFAULT_UI_LOCALE,
    createdAt: now,
    updatedAt: now
  };
}

/**
 * Checks whether a .collectbox backup schemaVersion is compatible with the
 * current application schemaVersion per DATABASE_SCHEMA.md §7.
 *
 * - backup > app: MUST be rejected (prompt user to update app).
 * - backup < app: Phase 1 does not support older-schema migrations yet (Phase 3).
 */
export function checkBackupSchemaCompatibility(
  backupSchemaVersion: number,
  appSchemaVersion: number = SCHEMA_VERSION
): SchemaCompatibilityResult {
  if (!Number.isInteger(backupSchemaVersion) || backupSchemaVersion < 1) {
    return {
      compatible: false,
      appSchemaVersion,
      backupSchemaVersion,
      reason: "invalid_schema_version"
    };
  }

  if (backupSchemaVersion > appSchemaVersion) {
    return {
      compatible: false,
      appSchemaVersion,
      backupSchemaVersion,
      reason: "newer_schema_unsupported"
    };
  }

  if (backupSchemaVersion < appSchemaVersion) {
    return {
      compatible: false,
      appSchemaVersion,
      backupSchemaVersion,
      reason: "older_schema_migration_unavailable"
    };
  }

  return {
    compatible: true,
    appSchemaVersion,
    backupSchemaVersion
  };
}
