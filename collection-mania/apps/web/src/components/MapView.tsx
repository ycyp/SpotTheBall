"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ENTRY_STATUSES,
  type Collection,
  type EntryStatus
} from "@collection-mania/core";
import { createTranslator } from "@collection-mania/i18n";
import type { MappableEntryItem } from "@collection-mania/usecases";
import type { MapMarkerData } from "@/lib/map-adapter";
import { getClientRuntime } from "@/lib/runtime";
import { useUiStore, type VisitedFilter } from "@/lib/ui-store";
import { CollectionMapCanvas } from "./CollectionMapCanvas";
import { StatusBadges } from "./StatusBadges";

export function MapView() {
  const locale = useUiStore((s) => s.locale);
  const mapCollectionId = useUiStore((s) => s.mapCollectionId);
  const mapFocus = useUiStore((s) => s.mapFocus);
  const statusFilter = useUiStore((s) => s.statusFilter);
  const visitedFilter = useUiStore((s) => s.visitedFilter);
  const searchQuery = useUiStore((s) => s.searchQuery);
  const revision = useUiStore((s) => s.revision);

  const setMapCollectionId = useUiStore((s) => s.setMapCollectionId);
  const clearMapFocus = useUiStore((s) => s.clearMapFocus);
  const setStatusFilter = useUiStore((s) => s.setStatusFilter);
  const setVisitedFilter = useUiStore((s) => s.setVisitedFilter);
  const setSearchQuery = useUiStore((s) => s.setSearchQuery);
  const openEntry = useUiStore((s) => s.openEntry);
  const openCollection = useUiStore((s) => s.openCollection);
  const tr = createTranslator(locale);

  const [collections, setCollections] = useState<Collection[]>([]);
  const [items, setItems] = useState<MappableEntryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const runtime = await getClientRuntime();
        const [colList, mappable] = await Promise.all([
          runtime.useCases.collections.listCollections(),
          runtime.useCases.entries.listMappableEntries({
            collectionId: mapCollectionId ?? undefined,
            status: statusFilter === "all" ? undefined : statusFilter,
            isVisited:
              visitedFilter === "all"
                ? undefined
                : visitedFilter === "visited",
            search: searchQuery || undefined
          })
        ]);
        if (active) {
          setCollections(colList);
          setItems(mappable);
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
  }, [mapCollectionId, statusFilter, visitedFilter, searchQuery, revision]);

  const activeCollection = mapCollectionId
    ? collections.find((c) => c.id === mapCollectionId)
    : undefined;

  const markers = useMemo<MapMarkerData[]>(
    () =>
      items.map((item) => ({
        id: item.entry.id,
        collectionId: item.entry.collectionId,
        title: item.entry.title,
        subtitle: item.collection.name,
        latitude: item.place.latitude,
        longitude: item.place.longitude,
        isVisited: item.display.isVisited,
        isCollected: item.display.isCollected,
        isExcluded: item.display.isExcluded,
        visitCount: item.display.visitCount,
        highlighted: mapFocus?.entryId === item.entry.id
      })),
    [items, mapFocus]
  );

  const focusPoint = mapFocus
    ? { latitude: mapFocus.latitude, longitude: mapFocus.longitude }
    : null;

  return (
    <div className="space-y-5" data-testid="map-view">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            {activeCollection ? (
              <button
                type="button"
                onClick={() => openCollection(activeCollection.id)}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
              >
                ← 回到「{activeCollection.name}」項目列表
              </button>
            ) : null}
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              {activeCollection
                ? tr("map.collectionTitle", { name: activeCollection.name })
                : tr("map.globalTitle")}
            </h1>
            <p className="mt-1 text-sm text-slate-600">{tr("map.subtitle")}</p>
          </div>

          <span
            data-testid="map-marker-count"
            className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700"
          >
            {tr("map.markerCount", { count: items.length })}
          </span>
        </div>

        {/* Scope & Filters */}
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <select
            data-testid="map-scope-select"
            value={mapCollectionId ?? "global"}
            onChange={(e) =>
              setMapCollectionId(
                e.target.value === "global" ? null : e.target.value
              )
            }
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="global">{tr("map.scopeGlobal")}</option>
            {collections.map((col) => (
              <option key={col.id} value={col.id}>
                {col.name}
              </option>
            ))}
          </select>

          <select
            data-testid="map-status-filter"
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
            data-testid="map-visited-filter"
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

          <input
            type="search"
            data-testid="map-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={tr("entries.searchPlaceholder")}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {mapFocus ? (
          <div
            data-testid="map-focus-banner"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm text-indigo-900"
          >
            <span>
              已定位至：<strong>{mapFocus.title}</strong>（
              {mapFocus.latitude.toFixed(4)}, {mapFocus.longitude.toFixed(4)}）
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="map-focus-open-detail-btn"
                onClick={() => openEntry(mapFocus.collectionId, mapFocus.entryId)}
                className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {tr("map.openDetail")}
              </button>
              <button
                type="button"
                onClick={clearMapFocus}
                className="text-xs font-medium text-indigo-700 hover:underline"
              >
                {tr("common.close")}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* MapLibre GL JS Adapter Canvas */}
      <CollectionMapCanvas
        markers={markers}
        focusPoint={focusPoint}
        onSelectMarker={(marker) => openEntry(marker.collectionId, marker.id)}
        attributionText={tr("map.attribution")}
      />

      {/* Accessible mappable entries list synchronized with map markers */}
      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {tr("common.loading")}
        </div>
      ) : items.length === 0 ? (
        <div
          data-testid="map-empty-state"
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500"
        >
          {tr("map.empty")}
        </div>
      ) : (
        <div
          className="grid gap-3 sm:grid-cols-2"
          data-testid="map-entry-list"
        >
          {items.map((item) => (
            <button
              key={item.entry.id}
              type="button"
              data-testid={`map-list-item-${item.entry.id}`}
              onClick={() => openEntry(item.entry.collectionId, item.entry.id)}
              className={`flex items-center justify-between gap-3 rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:border-indigo-300 ${
                mapFocus?.entryId === item.entry.id
                  ? "border-indigo-500 ring-2 ring-indigo-200"
                  : "border-slate-200"
              }`}
            >
              <div className="min-w-0">
                <div className="truncate font-semibold text-slate-900">
                  {item.entry.title}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {item.collection.name}・{item.place.latitude.toFixed(4)},{" "}
                  {item.place.longitude.toFixed(4)}・半徑{" "}
                  {item.effectiveCheckinRadiusMeters}m
                </div>
              </div>
              <StatusBadges display={item.display} locale={locale} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
