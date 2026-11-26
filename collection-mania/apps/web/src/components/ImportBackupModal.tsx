"use client";

import { useState } from "react";
import { createTranslator } from "@collection-mania/i18n";
import { formatBackupError, getClientRuntime } from "@/lib/runtime";
import { useUiStore } from "@/lib/ui-store";

export function ImportBackupModal() {
  const locale = useUiStore((s) => s.locale);
  const pendingImport = useUiStore((s) => s.pendingImport);
  const setPendingImport = useUiStore((s) => s.setPendingImport);
  const showToast = useUiStore((s) => s.showToast);
  const goHome = useUiStore((s) => s.goHome);
  const bumpRevision = useUiStore((s) => s.bumpRevision);
  const setLocale = useUiStore((s) => s.setLocale);
  const [busy, setBusy] = useState(false);

  if (!pendingImport) {
    return null;
  }

  const tr = createTranslator(locale);

  async function handleConfirmReplace() {
    if (!pendingImport?.inspected) {
      return;
    }
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      const result = await runtime.backupService.importCollectboxReplace(
        pendingImport.bytes,
        { fileName: pendingImport.fileName }
      );
      const settings = await runtime.repos.settings.get();
      setLocale(settings.uiLocale);
      setPendingImport(null);
      goHome();
      bumpRevision();
      showToast({
        kind: "success",
        text: tr("backup.restoreSuccess", { blobs: result.restoredBlobCount })
      });
    } catch (error) {
      setPendingImport({
        ...pendingImport,
        error: formatBackupError(error, tr)
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      data-testid="import-backup-modal"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="text-lg font-bold text-slate-900">
          {tr("backup.importModalTitle")}
        </h2>
        <p className="mt-1 text-xs text-slate-500">{pendingImport.fileName}</p>

        {pendingImport.error ? (
          <div
            data-testid="import-backup-error"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
          >
            {pendingImport.error}
          </div>
        ) : null}

        {pendingImport.inspected ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              <div className="font-semibold text-slate-900">
                {tr("backup.summaryTitle")}
              </div>
              <div className="mt-1">
                {tr("backup.summaryCreatedAt", {
                  value: pendingImport.inspected.manifest.createdAt
                })}
              </div>
              <div>
                {tr("backup.summaryVersion", {
                  formatVersion: pendingImport.inspected.manifest.formatVersion,
                  schemaVersion: pendingImport.inspected.manifest.schemaVersion
                })}
              </div>
              <div className="mt-1 font-medium text-slate-900">
                {tr("backup.summaryCounts", {
                  collections:
                    pendingImport.inspected.manifest.counts.collections,
                  entries: pendingImport.inspected.manifest.counts.entries,
                  places: pendingImport.inspected.manifest.counts.places,
                  visits: pendingImport.inspected.manifest.counts.visits,
                  media: pendingImport.inspected.manifest.counts.media
                })}
              </div>
            </div>

            <div
              data-testid="import-overwrite-warning"
              className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-medium text-amber-900"
            >
              {tr("backup.overwriteWarning")}
            </div>
          </div>
        ) : null}

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setPendingImport(null)}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {tr("common.close")}
          </button>

          {pendingImport.inspected && !pendingImport.error ? (
            <button
              type="button"
              disabled={busy}
              data-testid="confirm-import-replace-btn"
              onClick={handleConfirmReplace}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {busy ? tr("common.loading") : tr("backup.confirmReplace")}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
