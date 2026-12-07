"use client";

import { useEffect, useState } from "react";
import { createTranslator } from "@collection-mania/i18n";
import { isCapacitorNativePlatform } from "@/lib/backup-export-adapter";
import { offlineReadyMessageKey } from "@/lib/offline-ready-label";
import type { RuntimeStorageEngine } from "@/lib/native-storage-bootstrap";
import { getClientRuntime } from "@/lib/runtime";
import { useUiStore } from "@/lib/ui-store";
import { EntriesView } from "./EntriesView";
import { EntryDetailView } from "./EntryDetailView";
import { HomeView } from "./HomeView";
import { ImportBackupModal } from "./ImportBackupModal";
import { MapView } from "./MapView";
import { SettingsView } from "./SettingsView";
import { TimelineView } from "./TimelineView";

export function CollectionManiaApp() {
  const view = useUiStore((s) => s.view);
  const locale = useUiStore((s) => s.locale);
  const toast = useUiStore((s) => s.toast);
  const goHome = useUiStore((s) => s.goHome);
  const openGlobalMap = useUiStore((s) => s.openGlobalMap);
  const openTimeline = useUiStore((s) => s.openTimeline);
  const openSettings = useUiStore((s) => s.openSettings);
  const setLocale = useUiStore((s) => s.setLocale);
  const showToast = useUiStore((s) => s.showToast);

  const tr = createTranslator(locale);
  const [storageEngine, setStorageEngine] =
    useState<RuntimeStorageEngine>("dexie");

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      isCapacitorNativePlatform()
    ) {
      return;
    }
    void navigator.serviceWorker.register("/sw.js").catch(() => {
      // Service Worker registration failure must never block Local-First app startup
    });
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const runtime = await getClientRuntime();
        const settings = await runtime.repos.settings.get();
        if (active) {
          setLocale(settings.uiLocale);
          setStorageEngine(runtime.storageEngine);
          if (runtime.storageMigrationError) {
            showToast({
              kind: "error",
              text: createTranslator(settings.uiLocale)(
                "settings.storageMigrationFailed",
                { detail: runtime.storageMigrationError }
              )
            });
          }
        }
      } catch (error) {
        if (active) {
          showToast({
            kind: "error",
            text: error instanceof Error ? error.message : String(error)
          });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [setLocale, showToast]);

  const navClass = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium ${
      active
        ? "bg-indigo-50 text-indigo-700"
        : "text-slate-600 hover:bg-slate-100"
    }`;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={goHome}
            className="flex items-center gap-2.5 text-left"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-sm font-black text-white">
              CM
            </span>
            <div>
              <div className="text-sm font-bold text-slate-900">
                {tr("app.name")}
              </div>
              <div className="text-[11px] text-slate-500">
                {tr(offlineReadyMessageKey(storageEngine))}
              </div>
            </div>
          </button>

          <nav className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="nav-home-btn"
              onClick={goHome}
              className={navClass(
                view === "home" || view === "entries" || view === "detail"
              )}
            >
              {tr("nav.home")}
            </button>
            <button
              type="button"
              data-testid="nav-map-btn"
              onClick={openGlobalMap}
              className={navClass(view === "map")}
            >
              {tr("nav.map")}
            </button>
            <button
              type="button"
              data-testid="nav-timeline-btn"
              onClick={openTimeline}
              className={navClass(view === "timeline")}
            >
              {tr("nav.timeline")}
            </button>
            <button
              type="button"
              data-testid="nav-settings-btn"
              onClick={openSettings}
              className={navClass(view === "settings")}
            >
              {tr("nav.settings")}
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6">
        {toast ? (
          <div
            data-testid="app-toast"
            className={`mb-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
              toast.kind === "error"
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : toast.kind === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-indigo-200 bg-indigo-50 text-indigo-800"
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => showToast(null)}
              className="text-xs font-semibold opacity-70 hover:opacity-100"
            >
              {tr("common.close")}
            </button>
          </div>
        ) : null}

        {view === "home" ? <HomeView /> : null}
        {view === "entries" ? <EntriesView /> : null}
        {view === "detail" ? <EntryDetailView /> : null}
        {view === "map" ? <MapView /> : null}
        {view === "timeline" ? <TimelineView /> : null}
        {view === "settings" ? <SettingsView /> : null}
      </main>

      <ImportBackupModal />
    </div>
  );
}
