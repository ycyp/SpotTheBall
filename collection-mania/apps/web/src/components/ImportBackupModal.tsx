"use client";

import { useEffect, useState } from "react";
import type {
  MergeCollectboxPreviewResult,
  MergeConflictChoice,
  MergeConflictResolution
} from "@collection-mania/backup";
import type { MergeableRow } from "@collection-mania/core";
import { createTranslator } from "@collection-mania/i18n";
import { formatBackupError, getClientRuntime } from "@/lib/runtime";
import { useUiStore } from "@/lib/ui-store";

type ImportMode = "replace" | "merge";

const TABLE_LABELS: Record<string, string> = {
  appSettings: "應用程式設定",
  collections: "收藏清單",
  places: "地點",
  collectionEntries: "收藏項目",
  visits: "到訪紀錄",
  media: "媒體照片",
  entryMedia: "項目照片關聯",
  visitMedia: "造訪照片關聯",
  categories: "分類",
  tags: "標籤",
  entryTags: "項目標籤",
  customFields: "自訂欄位",
  fieldValues: "自訂欄位值",
  translations: "多語翻譯",
  catalogTemplates: "範本",
  catalogTemplateEntries: "範本項目",
  backupHistory: "備份紀錄"
};

function conflictKey(table: string, id: string): string {
  return `${table}::${id}`;
}

function summarizeRow(row: MergeableRow): string[] {
  const rec = row as unknown as Record<string, unknown>;
  const lines: string[] = [];

  if (typeof rec.title === "string") lines.push(`名稱：${rec.title}`);
  if (typeof rec.name === "string") lines.push(`名稱：${rec.name}`);
  if (typeof rec.status === "string") lines.push(`狀態：${rec.status}`);
  if (typeof rec.description === "string" && rec.description) {
    lines.push(`描述：${rec.description}`);
  }
  if (typeof rec.notes === "string" && rec.notes) {
    lines.push(`心得：${rec.notes}`);
  }
  if (typeof rec.storageKey === "string") {
    lines.push(`檔案鍵：${rec.storageKey}`);
  }
  if (typeof rec.sha256 === "string") {
    lines.push(`SHA-256：${rec.sha256.slice(0, 16)}…`);
  }
  if (typeof rec.defaultCheckinRadiusMeters === "number") {
    lines.push(`預設半徑：${rec.defaultCheckinRadiusMeters}m`);
  }
  if (typeof rec.defaultAccuracyMeters === "number") {
    lines.push(`精度門檻：${rec.defaultAccuracyMeters}m`);
  }
  if (typeof rec.uiLocale === "string") {
    lines.push(`語言：${rec.uiLocale}`);
  }
  if (typeof rec.lastBackupAt === "string") {
    lines.push(`上次備份：${rec.lastBackupAt}`);
  }
  if (typeof rec.text === "string") {
    lines.push(`譯文：${rec.text}`);
  }
  if (typeof rec.deletedAt === "string") {
    lines.push(`已軟刪除：${rec.deletedAt}`);
  }
  lines.push(`更新時間：${row.updatedAt}`);

  return lines;
}

export function ImportBackupModal() {
  const locale = useUiStore((s) => s.locale);
  const pendingImport = useUiStore((s) => s.pendingImport);
  const setPendingImport = useUiStore((s) => s.setPendingImport);
  const showToast = useUiStore((s) => s.showToast);
  const goHome = useUiStore((s) => s.goHome);
  const bumpRevision = useUiStore((s) => s.bumpRevision);
  const setLocale = useUiStore((s) => s.setLocale);

  const [mode, setMode] = useState<ImportMode | null>(null);
  const [mergePreview, setMergePreview] =
    useState<MergeCollectboxPreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [choices, setChoices] = useState<Record<string, MergeConflictChoice>>(
    {}
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMode(null);
    setMergePreview(null);
    setPreviewLoading(false);
    setChoices({});
    setBusy(false);
  }, [pendingImport?.fileName, pendingImport?.bytes]);

  if (!pendingImport) {
    return null;
  }

  const tr = createTranslator(locale);

  async function handleSelectMode(nextMode: ImportMode) {
    if (!pendingImport?.inspected || busy) {
      return;
    }
    setMode(nextMode);
    if (nextMode === "replace") {
      return;
    }

    setPreviewLoading(true);
    setMergePreview(null);
    setChoices({});
    try {
      const runtime = await getClientRuntime();
      const preview = await runtime.backupService.importCollectboxMergePreview(
        pendingImport.bytes
      );
      setMergePreview(preview);
    } catch (error) {
      setPendingImport({
        ...pendingImport,
        error: formatBackupError(error, tr)
      });
    } finally {
      setPreviewLoading(false);
    }
  }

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

  async function handleConfirmMerge() {
    if (!pendingImport?.inspected || !mergePreview) {
      return;
    }

    const resolutions: MergeConflictResolution[] = [];
    for (const conflict of mergePreview.conflicts) {
      const choice = choices[conflictKey(conflict.table, conflict.id)];
      if (!choice) {
        return;
      }
      resolutions.push({
        table: conflict.table,
        id: conflict.id,
        choice
      });
    }

    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      const result = await runtime.backupService.importCollectboxMerge(
        pendingImport.bytes,
        {
          fileName: pendingImport.fileName,
          resolutions: resolutions.length > 0 ? resolutions : undefined
        }
      );
      const settings = await runtime.repos.settings.get();
      setLocale(settings.uiLocale);
      setPendingImport(null);
      bumpRevision();
      showToast({
        kind: "success",
        text: tr("backup.mergeSuccess", { blobs: result.writtenBlobCount })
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

  const totalConflicts = mergePreview?.conflicts.length ?? 0;
  const resolvedCount =
    mergePreview?.conflicts.filter(
      (c) => choices[conflictKey(c.table, c.id)] !== undefined
    ).length ?? 0;
  const remainingConflicts = totalConflicts - resolvedCount;
  const canConfirmMerge =
    mode === "merge" &&
    !previewLoading &&
    mergePreview !== null &&
    remainingConflicts === 0 &&
    !busy;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      data-testid="import-backup-modal"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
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

        {pendingImport.inspected && !pendingImport.error ? (
          <div className="mt-4 space-y-4">
            {/* Manifest summary */}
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

            {/* Explicit Mode Selection (never defaults to overwrite) */}
            <div>
              <div className="text-sm font-semibold text-slate-900">
                {tr("backup.selectModeTitle")}
              </div>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={busy}
                  data-testid="import-mode-merge"
                  onClick={() => handleSelectMode("merge")}
                  className={`rounded-xl border p-4 text-left transition ${
                    mode === "merge"
                      ? "border-indigo-600 bg-indigo-50 ring-2 ring-indigo-200"
                      : "border-slate-200 bg-white hover:border-indigo-300"
                  }`}
                >
                  <div className="text-sm font-bold text-slate-900">
                    {tr("backup.modeMergeTitle")}
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {tr("backup.modeMergeDesc")}
                  </p>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  data-testid="import-mode-replace"
                  onClick={() => handleSelectMode("replace")}
                  className={`rounded-xl border p-4 text-left transition ${
                    mode === "replace"
                      ? "border-rose-600 bg-rose-50 ring-2 ring-rose-200"
                      : "border-slate-200 bg-white hover:border-rose-300"
                  }`}
                >
                  <div className="text-sm font-bold text-slate-900">
                    {tr("backup.modeReplaceTitle")}
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {tr("backup.modeReplaceDesc")}
                  </p>
                </button>
              </div>
            </div>

            {/* Replace Mode Warning */}
            {mode === "replace" ? (
              <div
                data-testid="import-overwrite-warning"
                className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-medium text-amber-900"
              >
                {tr("backup.overwriteWarning")}
              </div>
            ) : null}

            {/* Merge Mode Preview & Conflict Resolution */}
            {mode === "merge" ? (
              <div className="space-y-3">
                {previewLoading ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                    {tr("common.loading")}
                  </div>
                ) : mergePreview ? (
                  <>
                    <div
                      data-testid="merge-preview-summary"
                      className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-sm font-medium text-indigo-900"
                    >
                      {tr("backup.mergeSummary", {
                        inserted: mergePreview.merge.summary.insertedCount,
                        takenIncoming:
                          mergePreview.merge.summary.takenIncomingCount,
                        kept: mergePreview.merge.summary.keptCount,
                        conflicts: mergePreview.merge.summary.conflictCount
                      })}
                    </div>

                    {!mergePreview.hasConflicts ? (
                      <div
                        data-testid="merge-no-conflicts"
                        className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800"
                      >
                        {tr("backup.mergeNoConflicts")}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm font-medium text-amber-900">
                          {tr("backup.mergeConflictsBanner", {
                            count: totalConflicts
                          })}
                        </div>

                        <div
                          className="space-y-3"
                          data-testid="merge-conflict-list"
                        >
                          {mergePreview.conflicts.map((conflict) => {
                            const key = conflictKey(
                              conflict.table,
                              conflict.id
                            );
                            const selected = choices[key];
                            const tableLabel =
                              TABLE_LABELS[conflict.table] ?? conflict.table;
                            const reasonLabel =
                              conflict.reason === "both-edited"
                                ? tr("backup.conflictReasonBothEdited")
                                : tr("backup.conflictReasonSameUpdatedAt");

                            return (
                              <div
                                key={key}
                                data-testid={`conflict-row-${conflict.table}-${conflict.id}`}
                                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <span className="font-bold text-slate-900">
                                    {tableLabel}（{conflict.table}）
                                  </span>
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                                    {reasonLabel}
                                  </span>
                                </div>
                                <div className="mt-0.5 break-all font-mono text-[11px] text-slate-400">
                                  ID: {conflict.id}
                                </div>

                                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                  <div
                                    className={`rounded-lg border p-3 text-xs ${
                                      selected === "local"
                                        ? "border-indigo-500 bg-indigo-50/70"
                                        : "border-slate-200 bg-slate-50"
                                    }`}
                                  >
                                    <div className="font-bold text-slate-800">
                                      本機版本（Local）
                                    </div>
                                    <ul className="mt-1 space-y-0.5 text-slate-600">
                                      {summarizeRow(conflict.local).map(
                                        (line, idx) => (
                                          <li key={idx} className="break-all">
                                            {line}
                                          </li>
                                        )
                                      )}
                                    </ul>
                                    <button
                                      type="button"
                                      data-testid="conflict-choose-local"
                                      onClick={() =>
                                        setChoices((prev) => ({
                                          ...prev,
                                          [key]: "local"
                                        }))
                                      }
                                      className={`mt-2.5 w-full rounded-lg px-3 py-1.5 text-xs font-semibold ${
                                        selected === "local"
                                          ? "bg-indigo-600 text-white"
                                          : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                                      }`}
                                    >
                                      {tr("backup.conflictChooseLocal")}
                                    </button>
                                  </div>

                                  <div
                                    className={`rounded-lg border p-3 text-xs ${
                                      selected === "incoming"
                                        ? "border-teal-600 bg-teal-50/70"
                                        : "border-slate-200 bg-slate-50"
                                    }`}
                                  >
                                    <div className="font-bold text-slate-800">
                                      備份版本（Incoming）
                                    </div>
                                    <ul className="mt-1 space-y-0.5 text-slate-600">
                                      {summarizeRow(conflict.incoming).map(
                                        (line, idx) => (
                                          <li key={idx} className="break-all">
                                            {line}
                                          </li>
                                        )
                                      )}
                                    </ul>
                                    <button
                                      type="button"
                                      data-testid="conflict-choose-incoming"
                                      onClick={() =>
                                        setChoices((prev) => ({
                                          ...prev,
                                          [key]: "incoming"
                                        }))
                                      }
                                      className={`mt-2.5 w-full rounded-lg px-3 py-1.5 text-xs font-semibold ${
                                        selected === "incoming"
                                          ? "bg-teal-600 text-white"
                                          : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                                      }`}
                                    >
                                      {tr("backup.conflictChooseIncoming")}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {remainingConflicts > 0 ? (
                          <div
                            data-testid="merge-unresolved-hint"
                            className="text-xs font-medium text-rose-700"
                          >
                            {tr("backup.conflictUnresolvedHint", {
                              remaining: remainingConflicts
                            })}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            ) : null}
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

          {pendingImport.inspected && !pendingImport.error && mode === "replace" ? (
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

          {pendingImport.inspected && !pendingImport.error && mode === "merge" ? (
            <button
              type="button"
              disabled={!canConfirmMerge}
              data-testid="confirm-import-merge-btn"
              onClick={handleConfirmMerge}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {busy ? tr("common.loading") : tr("backup.confirmMerge")}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
