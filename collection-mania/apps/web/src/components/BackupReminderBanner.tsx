"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_BACKUP_REMINDER_MAX_AGE_DAYS,
  shouldRemindBackup,
  type ISODateTime
} from "@collection-mania/core";
import { createTranslator } from "@collection-mania/i18n";
import { getClientRuntime } from "@/lib/runtime";
import { useUiStore } from "@/lib/ui-store";

export interface BackupReminderBannerProps {
  onExport: () => Promise<void> | void;
  busy?: boolean;
}

interface ReminderSnapshot {
  visible: boolean;
  lastBackupAt?: ISODateTime;
  entryCount: number;
  mediaCount: number;
}

export function BackupReminderBanner({
  onExport,
  busy = false
}: BackupReminderBannerProps) {
  const locale = useUiStore((s) => s.locale);
  const revision = useUiStore((s) => s.revision);
  const dismissed = useUiStore((s) => s.backupReminderDismissed);
  const dismiss = useUiStore((s) => s.dismissBackupReminder);
  const tr = createTranslator(locale);

  const [state, setState] = useState<ReminderSnapshot>({
    visible: false,
    entryCount: 0,
    mediaCount: 0
  });

  useEffect(() => {
    if (dismissed) {
      return;
    }

    let active = true;
    (async () => {
      try {
        const runtime = await getClientRuntime();
        const [settings, entries, media] = await Promise.all([
          runtime.repos.settings.get(),
          runtime.repos.entries.list(),
          runtime.repos.media.list()
        ]);

        const visible = shouldRemindBackup({
          lastBackupAt: settings.lastBackupAt,
          now: new Date().toISOString(),
          entryCount: entries.length,
          mediaCount: media.length
        });

        if (active) {
          setState({
            visible,
            lastBackupAt: settings.lastBackupAt,
            entryCount: entries.length,
            mediaCount: media.length
          });
        }
      } catch {
        if (active) {
          setState((prev) => ({ ...prev, visible: false }));
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [revision, dismissed]);

  if (dismissed || !state.visible) {
    return null;
  }

  const description = state.lastBackupAt
    ? tr("backup.reminderStale", {
        lastBackupAt: new Date(state.lastBackupAt).toLocaleString("zh-TW"),
        days: DEFAULT_BACKUP_REMINDER_MAX_AGE_DAYS,
        entries: state.entryCount,
        media: state.mediaCount
      })
    : tr("backup.reminderNever", {
        entries: state.entryCount,
        media: state.mediaCount
      });

  return (
    <div
      role="status"
      data-testid="backup-reminder-banner"
      className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 shadow-sm sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="space-y-1">
        <div className="text-sm font-bold text-amber-950">
          {tr("backup.reminderTitle")}
        </div>
        <p className="text-xs leading-relaxed text-amber-900">{description}</p>
      </div>

      <div className="flex shrink-0 flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          data-testid="backup-reminder-export-btn"
          onClick={() => {
            void onExport();
          }}
          className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
        >
          {tr("backup.reminderAction")}
        </button>
        <button
          type="button"
          disabled={busy}
          data-testid="backup-reminder-dismiss-btn"
          onClick={dismiss}
          className="rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
        >
          {tr("backup.reminderDismiss")}
        </button>
      </div>
    </div>
  );
}
