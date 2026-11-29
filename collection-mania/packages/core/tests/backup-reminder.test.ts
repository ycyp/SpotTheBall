import { describe, expect, it } from "vitest";
import {
  DEFAULT_BACKUP_REMINDER_MAX_AGE_DAYS,
  shouldRemindBackup
} from "../src/index.js";

const NOW = "2026-11-29T12:00:00.000Z";
const DAYS_AGO = (days: number, extraMs = 0): string =>
  new Date(Date.parse(NOW) - days * 24 * 60 * 60 * 1000 - extraMs).toISOString();

describe("shouldRemindBackup (Spec v1.2 §10.3, §13)", () => {
  it("defaults maxAgeDays to 7", () => {
    expect(DEFAULT_BACKUP_REMINDER_MAX_AGE_DAYS).toBe(7);
  });

  it("returns false when there are no entries AND no media, even with no lastBackupAt or stale backup", () => {
    expect(
      shouldRemindBackup({
        lastBackupAt: undefined,
        now: NOW,
        entryCount: 0,
        mediaCount: 0
      })
    ).toBe(false);

    expect(
      shouldRemindBackup({
        lastBackupAt: DAYS_AGO(30),
        now: NOW,
        entryCount: 0,
        mediaCount: 0
      })
    ).toBe(false);
  });

  it("returns true when entryCount >= 1 or mediaCount >= 1 and lastBackupAt is missing", () => {
    expect(
      shouldRemindBackup({
        lastBackupAt: undefined,
        now: NOW,
        entryCount: 1,
        mediaCount: 0
      })
    ).toBe(true);

    expect(
      shouldRemindBackup({
        lastBackupAt: null,
        now: NOW,
        entryCount: 0,
        mediaCount: 1
      })
    ).toBe(true);

    expect(
      shouldRemindBackup({
        now: new Date(NOW),
        entryCount: 5,
        mediaCount: 3
      })
    ).toBe(true);
  });

  it("returns false when lastBackupAt is within 7 days (including exact 7-day boundary)", () => {
    expect(
      shouldRemindBackup({
        lastBackupAt: NOW,
        now: NOW,
        entryCount: 10,
        mediaCount: 4
      })
    ).toBe(false);

    expect(
      shouldRemindBackup({
        lastBackupAt: DAYS_AGO(6),
        now: NOW,
        entryCount: 2,
        mediaCount: 0
      })
    ).toBe(false);

    // Exact 7 days (not strictly > 7 days) -> still within 7 days
    expect(
      shouldRemindBackup({
        lastBackupAt: DAYS_AGO(7, 0),
        now: NOW,
        entryCount: 1,
        mediaCount: 1
      })
    ).toBe(false);
  });

  it("returns true when lastBackupAt is strictly older than 7 days", () => {
    expect(
      shouldRemindBackup({
        lastBackupAt: DAYS_AGO(7, 1),
        now: NOW,
        entryCount: 1,
        mediaCount: 0
      })
    ).toBe(true);

    expect(
      shouldRemindBackup({
        lastBackupAt: DAYS_AGO(14),
        now: NOW,
        entryCount: 0,
        mediaCount: 2
      })
    ).toBe(true);
  });

  it("supports custom maxAgeDays override", () => {
    expect(
      shouldRemindBackup({
        lastBackupAt: DAYS_AGO(3),
        now: NOW,
        entryCount: 1,
        mediaCount: 0,
        maxAgeDays: 3
      })
    ).toBe(false);

    expect(
      shouldRemindBackup({
        lastBackupAt: DAYS_AGO(4),
        now: NOW,
        entryCount: 1,
        mediaCount: 0,
        maxAgeDays: 3
      })
    ).toBe(true);
  });
});
