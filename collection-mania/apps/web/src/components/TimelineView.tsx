"use client";

import { useEffect, useState } from "react";
import type { UUID } from "@collection-mania/core";
import { createTranslator } from "@collection-mania/i18n";
import type { TimelineVisitItem } from "@collection-mania/usecases";
import { getClientRuntime } from "@/lib/runtime";
import { formatVisitedAtWithOffset } from "@/lib/visited-at-label";
import { useUiStore } from "@/lib/ui-store";
import { StatusBadges } from "./StatusBadges";

export function TimelineView() {
  const locale = useUiStore((s) => s.locale);
  const revision = useUiStore((s) => s.revision);
  const openEntry = useUiStore((s) => s.openEntry);
  const openMapFocusedOn = useUiStore((s) => s.openMapFocusedOn);
  const showToast = useUiStore((s) => s.showToast);
  const bumpRevision = useUiStore((s) => s.bumpRevision);
  const tr = createTranslator(locale);

  const [items, setItems] = useState<TimelineVisitItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<UUID | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const runtime = await getClientRuntime();
        const timeline = await runtime.useCases.visits.listVisitTimeline();
        if (active) {
          setItems(timeline);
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

  async function handleDeleteVisit(visitId: UUID) {
    setBusyId(visitId);
    try {
      const runtime = await getClientRuntime();
      await runtime.useCases.visits.deleteVisit(visitId);
      bumpRevision();
    } catch (error) {
      showToast({
        kind: "error",
        text: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5" data-testid="timeline-view">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">
          {tr("timeline.title")}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{tr("timeline.subtitle")}</p>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          {tr("common.loading")}
        </div>
      ) : items.length === 0 ? (
        <div
          data-testid="timeline-empty-state"
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500"
        >
          {tr("timeline.empty")}
        </div>
      ) : (
        <div className="space-y-3" data-testid="timeline-list">
          {items.map((item) => {
            const hasCoords =
              item.place !== undefined &&
              typeof item.place.latitude === "number" &&
              typeof item.place.longitude === "number";

            return (
              <div
                key={item.visit.id}
                data-testid={`timeline-item-${item.visit.id}`}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-700">
                        {formatVisitedAtWithOffset(item.visit.visitedAt)}
                      </span>
                      <span
                        data-testid={`timeline-method-${item.visit.id}`}
                        className={`rounded-full px-2.5 py-0.5 font-semibold ${
                          item.visit.checkinMethod === "gps"
                            ? "bg-teal-100 text-teal-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {item.visit.checkinMethod === "gps"
                          ? tr("detail.visitMethodGps")
                          : tr("detail.visitMethodManual")}
                      </span>
                      {item.visit.checkinMethod === "gps" &&
                      item.visit.distanceToTarget !== undefined ? (
                        <span className="text-slate-500">
                          {tr("detail.visitDistance", {
                            meters: Math.round(item.visit.distanceToTarget)
                          })}
                        </span>
                      ) : null}
                      {item.visit.checkinMethod === "gps" &&
                      item.visit.accuracy !== undefined ? (
                        <span className="text-slate-500">
                          {tr("detail.visitAccuracy", {
                            meters: Math.round(item.visit.accuracy)
                          })}
                        </span>
                      ) : null}
                      {item.visit.rating ? (
                        <span className="font-medium text-amber-600">
                          {"★".repeat(item.visit.rating)}
                        </span>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        openEntry(item.entry.collectionId, item.entry.id)
                      }
                      className="text-left text-lg font-bold text-slate-900 hover:text-indigo-600"
                    >
                      {item.entry.title}
                    </button>

                    <div className="text-xs text-slate-500">
                      {item.collection.name}
                      {item.place ? `・${item.place.name}` : ""}
                    </div>

                    {item.visit.notes ? (
                      <p className="pt-1 text-sm text-slate-700">
                        {item.visit.notes}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-col items-end gap-2">
                    <StatusBadges display={item.display} locale={locale} />
                    <div className="flex flex-wrap items-center gap-2">
                      {hasCoords ? (
                        <button
                          type="button"
                          data-testid={`timeline-locate-${item.visit.id}`}
                          onClick={() =>
                            openMapFocusedOn({
                              entryId: item.entry.id,
                              collectionId: item.entry.collectionId,
                              latitude: item.place!.latitude!,
                              longitude: item.place!.longitude!,
                              title: item.entry.title
                            })
                          }
                          className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          {tr("timeline.locateOnMap")}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {tr("timeline.noCoordsHint")}
                        </span>
                      )}

                      <button
                        type="button"
                        disabled={busyId === item.visit.id}
                        data-testid={`timeline-delete-visit-${item.visit.id}`}
                        onClick={() => handleDeleteVisit(item.visit.id)}
                        className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                      >
                        {tr("detail.deleteVisit")}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
