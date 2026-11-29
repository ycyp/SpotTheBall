"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_CHECKIN_RADIUS_METERS,
  ENTRY_STATUSES,
  type EntryStatus,
  type Translation
} from "@collection-mania/core";
import { createTranslator, resolveTranslatedField } from "@collection-mania/i18n";
import type {
  CollectionProgress,
  EntryListItem
} from "@collection-mania/usecases";
import { getClientRuntime } from "@/lib/runtime";
import { useUiStore, type VisitedFilter } from "@/lib/ui-store";
import { StatusBadges } from "./StatusBadges";
import { ThumbnailImg } from "./ThumbnailImg";

export function EntriesView() {
  const locale = useUiStore((s) => s.locale);
  const collectionId = useUiStore((s) => s.selectedCollectionId);
  const statusFilter = useUiStore((s) => s.statusFilter);
  const visitedFilter = useUiStore((s) => s.visitedFilter);
  const searchQuery = useUiStore((s) => s.searchQuery);
  const revision = useUiStore((s) => s.revision);
  const goHome = useUiStore((s) => s.goHome);
  const openEntry = useUiStore((s) => s.openEntry);
  const openCollectionMap = useUiStore((s) => s.openCollectionMap);
  const setStatusFilter = useUiStore((s) => s.setStatusFilter);
  const setVisitedFilter = useUiStore((s) => s.setVisitedFilter);
  const setSearchQuery = useUiStore((s) => s.setSearchQuery);
  const showToast = useUiStore((s) => s.showToast);
  const bumpRevision = useUiStore((s) => s.bumpRevision);
  const tr = createTranslator(locale);

  const [progress, setProgress] = useState<CollectionProgress | null>(null);
  const [entries, setEntries] = useState<EntryListItem[]>([]);
  const [translationsByEntryId, setTranslationsByEntryId] = useState<
    Record<string, Translation[]>
  >({});
  const [defaultRadius, setDefaultRadius] = useState(
    DEFAULT_CHECKIN_RADIUS_METERS
  );
  const [loading, setLoading] = useState(true);

  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<EntryStatus>("not_visited");
  const [placeName, setPlaceName] = useState("");
  const [placeLat, setPlaceLat] = useState("");
  const [placeLng, setPlaceLng] = useState("");
  const [radiusInput, setRadiusInput] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!collectionId) {
      return;
    }
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const runtime = await getClientRuntime();
        const [colProgress, list, settings] = await Promise.all([
          runtime.useCases.collections.getCollectionProgress(collectionId),
          runtime.useCases.entries.listEntriesWithDisplay(collectionId, {
            status: statusFilter === "all" ? undefined : statusFilter,
            isVisited:
              visitedFilter === "all"
                ? undefined
                : visitedFilter === "visited",
            search: searchQuery || undefined
          }),
          runtime.repos.settings.get()
        ]);

        const trMap: Record<string, Translation[]> = {};
        for (const item of list) {
          trMap[item.entry.id] = await runtime.repos.translations.listByOwner(
            "entry",
            item.entry.id
          );
        }

        if (active) {
          setProgress(colProgress ?? null);
          setEntries(list);
          setTranslationsByEntryId(trMap);
          setDefaultRadius(settings.defaultCheckinRadiusMeters);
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
  }, [collectionId, statusFilter, visitedFilter, searchQuery, revision]);

  if (!collectionId) {
    return null;
  }

  async function handleCreateEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!collectionId || !title.trim()) {
      return;
    }
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      let placeId: string | undefined;
      const parsedLat = placeLat.trim() ? Number(placeLat.trim()) : undefined;
      const parsedLng = placeLng.trim() ? Number(placeLng.trim()) : undefined;
      if (
        placeName.trim() ||
        (parsedLat !== undefined &&
          parsedLng !== undefined &&
          Number.isFinite(parsedLat) &&
          Number.isFinite(parsedLng))
      ) {
        const place = await runtime.useCases.places.createPlace({
          name: placeName.trim() || title.trim(),
          latitude:
            parsedLat !== undefined && Number.isFinite(parsedLat)
              ? parsedLat
              : undefined,
          longitude:
            parsedLng !== undefined && Number.isFinite(parsedLng)
              ? parsedLng
              : undefined
        });
        placeId = place.id;
      }

      const parsedRadius = radiusInput.trim()
        ? Number(radiusInput.trim())
        : undefined;

      await runtime.useCases.entries.createEntry({
        collectionId,
        title: title.trim(),
        description: description.trim() || undefined,
        status,
        placeId,
        checkinRadiusMeters:
          parsedRadius && Number.isFinite(parsedRadius) && parsedRadius > 0
            ? parsedRadius
            : undefined
      });

      setTitle("");
      setDescription("");
      setStatus("not_visited");
      setPlaceName("");
      setPlaceLat("");
      setPlaceLng("");
      setRadiusInput("");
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

  const stats = progress?.stats;
  const pctText =
    !stats || stats.percentage === null ? "—" : `${stats.percentage}%`;

  return (
    <div className="space-y-5" data-testid="entries-view">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <button
              type="button"
              data-testid="back-to-home-btn"
              onClick={goHome}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              ← {tr("common.back")}
            </button>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              {progress?.collection.name ?? tr("common.loading")}
            </h1>
            {stats ? (
              <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-slate-600">
                <span
                  data-testid="collection-completion-rate"
                  className="font-bold text-indigo-700"
                >
                  {tr("home.completionLabel")}：{pctText}
                </span>
                <span data-testid="collection-completion-detail">
                  {tr("home.progressDetail", {
                    completed: stats.completedCount,
                    eligible: stats.eligibleCount
                  })}
                  {stats.excludedCount > 0
                    ? ` ${tr("home.excludedNote", { count: stats.excludedCount })}`
                    : ""}
                </span>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="open-collection-map-btn"
              onClick={() => openCollectionMap(collectionId)}
              className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              {tr("entries.openCollectionMap")}
            </button>
            <button
              type="button"
              data-testid="open-create-entry-btn"
              onClick={() => setShowCreate(true)}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              + {tr("entries.newEntry")}
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <input
            type="search"
            data-testid="entries-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={tr("entries.searchPlaceholder")}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
          <select
            data-testid="entries-status-filter"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as EntryStatus | "all")
            }
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="all">{tr("entries.filterStatusAll")}</option>
            {ENTRY_STATUSES.map((st) => (
              <option key={st} value={st}>
                {tr(`status.${st}`)}
              </option>
            ))}
          </select>
          <select
            data-testid="entries-visited-filter"
            value={visitedFilter}
            onChange={(e) => setVisitedFilter(e.target.value as VisitedFilter)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="all">{tr("entries.filterVisitedAll")}</option>
            <option value="visited">{tr("entries.filterVisitedOnly")}</option>
            <option value="unvisited">
              {tr("entries.filterUnvisitedOnly")}
            </option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {tr("common.loading")}
        </div>
      ) : entries.length === 0 ? (
        <div
          data-testid="entries-empty-state"
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500"
        >
          {tr("entries.empty")}
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map((item) => {
            const displayTitle = resolveTranslatedField(
              item.entry.title,
              translationsByEntryId[item.entry.id] ?? [],
              "title",
              locale
            );

            return (
              <button
                key={item.entry.id}
                type="button"
                data-testid={`entry-row-${item.entry.id}`}
                onClick={() => openEntry(collectionId, item.entry.id)}
                className="flex w-full flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-indigo-300 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {item.previewMediaId ? (
                    <ThumbnailImg
                      mediaId={item.previewMediaId}
                      alt={displayTitle}
                      testId={`entry-thumb-${item.entry.id}`}
                      className="h-14 w-14 shrink-0 rounded-xl border border-slate-200 object-cover"
                    />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900">
                      {displayTitle}
                    </div>
                    {item.entry.description ? (
                      <div className="mt-0.5 truncate text-xs text-slate-500">
                        {item.entry.description}
                      </div>
                    ) : null}
                    <div className="mt-1 text-xs text-slate-400">
                      半徑 {item.effectiveCheckinRadiusMeters}m
                    </div>
                  </div>
                </div>
                <StatusBadges display={item.display} locale={locale} />
              </button>
            );
          })}
        </div>
      )}

      {showCreate ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4"
          data-testid="create-entry-modal"
        >
          <form
            onSubmit={handleCreateEntry}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-slate-900">
              {tr("entries.createModalTitle")}
            </h2>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {tr("entries.fieldTitle")}
              </label>
              <input
                type="text"
                required
                data-testid="entry-title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：松江城、東京巨蛋"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {tr("entries.fieldDescription")}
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
                {tr("entries.fieldStatus")}
              </label>
              <select
                data-testid="entry-initial-status-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as EntryStatus)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {ENTRY_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {tr(`status.${st}`)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {tr("entries.fieldPlaceName")}
              </label>
              <input
                type="text"
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
                placeholder="選填，非地點型收藏可留空"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  {tr("entries.fieldPlaceLat")}
                </label>
                <input
                  type="number"
                  step="any"
                  value={placeLat}
                  onChange={(e) => setPlaceLat(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  {tr("entries.fieldPlaceLng")}
                </label>
                <input
                  type="number"
                  step="any"
                  value={placeLng}
                  onChange={(e) => setPlaceLng(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {tr("entries.fieldRadius", { defaultRadius })}
              </label>
              <input
                type="number"
                min={1}
                value={radiusInput}
                onChange={(e) => setRadiusInput(e.target.value)}
                placeholder={String(defaultRadius)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                {tr("common.cancel")}
              </button>
              <button
                type="submit"
                disabled={busy}
                data-testid="submit-create-entry-btn"
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {tr("common.create")}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
