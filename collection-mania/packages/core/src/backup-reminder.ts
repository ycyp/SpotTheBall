import type { ISODateTime } from "./types.js";

/**
 * Default threshold in days before reminding the user to export a `.collectbox` backup
 * (Spec v1.2 §10.3, §13).
 */
export const DEFAULT_BACKUP_REMINDER_MAX_AGE_DAYS = 7;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface ShouldRemindBackupInput {
  /** Timestamp of the last successful `.collectbox` export (`AppSettings.lastBackupAt`). */
  lastBackupAt?: ISODateTime | null;
  /** Current timestamp (ISO-8601 string or Date). */
  now: ISODateTime | Date;
  /** Number of active (non-deleted) collection entries. */
  entryCount: number;
  /** Number of active (non-deleted) media records. */
  mediaCount: number;
  /** Maximum days allowed since last backup before reminding (default: 7). */
  maxAgeDays?: number;
}

/**
 * Pure domain rule deciding whether to prompt the user to export a local backup.
 *
 * Returns `true` iff:
 * - The user has accumulated local data (`entryCount >= 1 || mediaCount >= 1`), AND
 * - They have never backed up (`lastBackupAt` missing) OR `now - lastBackupAt > maxAgeDays` days.
 */
export function shouldRemindBackup(input: ShouldRemindBackupInput): boolean {
  const hasData = input.entryCount >= 1 || input.mediaCount >= 1;
  if (!hasData) {
    return false;
  }

  const maxAgeDays = input.maxAgeDays ?? DEFAULT_BACKUP_REMINDER_MAX_AGE_DAYS;
  const maxAgeMs = maxAgeDays * MS_PER_DAY;

  if (!input.lastBackupAt) {
    return true;
  }

  const nowMs =
    input.now instanceof Date ? input.now.getTime() : Date.parse(input.now);
  const lastBackupMs = Date.parse(input.lastBackupAt);

  if (Number.isNaN(lastBackupMs)) {
    return true;
  }
  if (Number.isNaN(nowMs)) {
    return false;
  }

  return nowMs - lastBackupMs > maxAgeMs;
}
