"use client";

import { useEffect, useRef, useState } from "react";
import type {
  CollectionType,
  CompletionKey,
  UUID
} from "@collection-mania/core";
import {
  BASEBALL_STADIUMS_DEV_SAMPLE,
  importCatalogTemplate
} from "@collection-mania/catalog";
import { createTranslator } from "@collection-mania/i18n";
import type { CollectionProgress } from "@collection-mania/usecases";
import { formatBackupError, getClientRuntime } from "@/lib/runtime";
import { useUiStore } from "@/lib/ui-store";
import { BackupReminderBanner } from "./BackupReminderBanner";
import { ThumbnailImg } from "./ThumbnailImg";

type CompletionPreset = "both" | "visited" | "collected";

const COMPLETION_PRESET_MAP: Record<CompletionPreset, CompletionKey[]> = {
  both: ["visited", "collected"],
  visited: ["visited"],
  collected: ["collected"]
};

export function HomeView() {
  const locale = useUiStore((s) => s.locale);
  const revision = useUiStore((s) => s.revision);
  const openCollection = useUiStore((s) => s.openCollection);
  const showToast = useUiStore((s) => s.showToast);
  const setPendingImport = useUiStore((s) => s.setPendingImport);
  const bumpRevision = useUiStore((s) => s.bumpRevision);
  const tr = createTranslator(locale);

  const [items, setItems] = useState<CollectionProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [collectionType, setCollectionType] =
    useState<CollectionType>("custom");
  const [completionPreset, setCompletionPreset] =
    useState<CompletionPreset>("both");

  const [deleteTarget, setDeleteTarget] = useState<{
    id: UUID;
    name: string;
  } | null>(null);
  const [keepMediaOnDelete, setKeepMediaOnDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const runtime = await getClientRuntime();
        const list =
          await runtime.useCases.collections.listCollectionsWithProgress();
        if (active) {
          setItems(list);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [revision]);

  async function handleCreateCollection(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      return;
    }
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      await runtime.useCases.collections.createCollection({
        name: name.trim(),
        description: description.trim() || undefined,
        collectionType,
        completionStatuses: COMPLETION_PRESET_MAP[completionPreset]
      });
      setName("");
      setDescription("");
      setCollectionType("custom");
      setCompletionPreset("both");
      setShowCreate(false);
      bumpRevision();
    } catch (error) {
      showToast({
        kind: "error",
        text: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleImportDevSample() {
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      const result = await importCatalogTemplate(
        runtime.repos,
        BASEBALL_STADIUMS_DEV_SAMPLE
      );
      bumpRevision();
      showToast({
        kind: "info",
        text: `已匯入「${result.collection.name}」（${result.entriesCount} 項，開發用未核可授權樣本）`
      });
    } catch (error) {
      showToast({
        kind: "error",
        text: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleExportBackup() {
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      const result = await runtime.backupService.exportCollectbox();
      await runtime.backupExportAdapter.exportFile({
        blob: result.blob,
        bytes: result.bytes,
        fileName: result.fileName
      });
      bumpRevision();
      showToast({
        kind: "success",
        text: tr("backup.exportSuccess", { fileName: result.fileName })
      });
    } catch (error) {
      showToast({
        kind: "error",
        text: formatBackupError(error, tr)
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleImportFileSelected(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) {
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      const runtime = await getClientRuntime();
      const inspected = await runtime.backupService.inspectCollectbox(bytes);
      setPendingImport({ fileName: file.name, bytes, inspected });
    } catch (error) {
      setPendingImport({
        fileName: file.name,
        bytes,
        error: formatBackupError(error, tr)
      });
    }
  }

  async function handleConfirmDeleteCollection() {
    if (!deleteTarget) {
      return;
    }
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      await runtime.useCases.collections.deleteCollection(deleteTarget.id, {
        cascadeEntries: true,
        keepMedia: keepMediaOnDelete
      });
      setDeleteTarget(null);
      setKeepMediaOnDelete(false);
      bumpRevision();
    } catch (error) {
      showToast({
        kind: "error",
        text: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6" data-testid="home-view">
      <BackupReminderBanner onExport={handleExportBackup} busy={busy} />

      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {tr("home.title")}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{tr("home.subtitle")}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="open-create-collection-btn"
            onClick={() => setShowCreate(true)}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            + {tr("home.newCollection")}
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="import-dev-sample-btn"
            onClick={handleImportDevSample}
            className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
          >
            {tr("home.importSample")}
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="home-export-backup-btn"
            onClick={handleExportBackup}
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {tr("home.exportBackup")}
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="home-import-backup-btn"
            onClick={() => importInputRef.current?.click()}
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {tr("home.importBackup")}
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".collectbox,.zip"
            data-testid="home-import-backup-input"
            onChange={handleImportFileSelected}
            className="hidden"
          />
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          {tr("common.loading")}
        </div>
      ) : items.length === 0 ? (
        <div
          data-testid="home-empty-state"
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500"
        >
          {tr("home.empty")}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map(({ collection, stats }) => {
            const pctText =
              stats.percentage === null ? "—" : `${stats.percentage}%`;
            const barWidth =
              stats.percentage === null
                ? 0
                : Math.min(100, Math.max(0, stats.percentage));

            return (
              <div
                key={collection.id}
                data-testid={`collection-card-${collection.id}`}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300"
              >
                <div>
                  {collection.coverMediaId ? (
                    <ThumbnailImg
                      mediaId={collection.coverMediaId}
                      alt={collection.name}
                      testId={`collection-thumb-${collection.id}`}
                      className="mb-3 h-36 w-full rounded-xl border border-slate-200 object-cover"
                    />
                  ) : null}
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openCollection(collection.id)}
                      className="text-left text-lg font-bold text-slate-900 hover:text-indigo-600"
                    >
                      {collection.name}
                    </button>
                    <span
                      data-testid="collection-visibility-badge"
                      className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600"
                    >
                      {collection.visibility === "private"
                        ? tr("common.privateBadge")
                        : collection.visibility}
                    </span>
                  </div>

                  <div className="mt-1 text-xs text-slate-500">
                    {tr(
                      `collectionType.${collection.collectionType}` as
                        | "collectionType.curated"
                        | "collectionType.custom"
                        | "collectionType.inventory"
                    )}
                    {collection.templateId
                      ? `・範本 ${collection.templateId}@${collection.templateVersion}`
                      : ""}
                  </div>

                  {collection.description ? (
                    <p className="mt-2 line-clamp-2 text-sm text-slate-600">
                      {collection.description}
                    </p>
                  ) : null}

                  <div className="mt-4">
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="font-medium text-slate-600">
                        {tr("home.completionLabel")}
                      </span>
                      <span
                        data-testid="collection-card-rate"
                        className="text-base font-bold text-indigo-700"
                      >
                        {pctText}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-indigo-600 transition-all"
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                    <div
                      data-testid="collection-card-progress-text"
                      className="mt-1.5 text-xs text-slate-500"
                    >
                      {tr("home.progressDetail", {
                        completed: stats.completedCount,
                        eligible: stats.eligibleCount
                      })}
                      {stats.excludedCount > 0
                        ? ` ${tr("home.excludedNote", { count: stats.excludedCount })}`
                        : ""}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => openCollection(collection.id)}
                    className="text-sm font-semibold text-indigo-600 hover:text-indigo-800"
                  >
                    開啟清單 →
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTarget({
                        id: collection.id,
                        name: collection.name
                      })
                    }
                    className="text-xs font-medium text-slate-400 hover:text-rose-600"
                  >
                    {tr("common.delete")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCreate ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4"
          data-testid="create-collection-modal"
        >
          <form
            onSubmit={handleCreateCollection}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-slate-900">
              {tr("home.createModalTitle")}
            </h2>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {tr("home.fieldName")}
              </label>
              <input
                type="text"
                required
                data-testid="collection-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：日本百名城、職棒球場"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {tr("home.fieldDescription")}
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {tr("home.fieldType")}
              </label>
              <select
                value={collectionType}
                onChange={(e) =>
                  setCollectionType(e.target.value as CollectionType)
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="custom">{tr("collectionType.custom")}</option>
                <option value="curated">{tr("collectionType.curated")}</option>
                <option value="inventory">
                  {tr("collectionType.inventory")}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {tr("home.fieldCompletion")}
              </label>
              <select
                value={completionPreset}
                onChange={(e) =>
                  setCompletionPreset(e.target.value as CompletionPreset)
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="both">{tr("home.completionBoth")}</option>
                <option value="visited">
                  {tr("home.completionVisitedOnly")}
                </option>
                <option value="collected">
                  {tr("home.completionCollectedOnly")}
                </option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
              >
                {tr("common.cancel")}
              </button>
              <button
                type="submit"
                disabled={busy}
                data-testid="submit-create-collection-btn"
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {tr("common.create")}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {deleteTarget ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4"
          data-testid="delete-collection-modal"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">
              {tr("home.deleteCollectionTitle")}
            </h2>
            <p className="text-sm text-slate-600">
              {tr("home.deleteCollectionDesc", { name: deleteTarget.name })}
            </p>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={keepMediaOnDelete}
                onChange={(e) => setKeepMediaOnDelete(e.target.checked)}
              />
              {tr("home.keepMediaLabel")}
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                {tr("common.cancel")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmDeleteCollection}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
              >
                {tr("common.delete")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
