"use client";

import { useEffect, useRef, useState } from "react";
import {
  SUPPORTED_LOCALES,
  type AppSettings,
  type CatalogTemplate,
  type Locale
} from "@collection-mania/core";
import { LOCALE_LABELS, createTranslator } from "@collection-mania/i18n";
import { formatBackupError, getClientRuntime } from "@/lib/runtime";
import { useUiStore } from "@/lib/ui-store";
import { BackupReminderBanner } from "./BackupReminderBanner";

export function SettingsView() {
  const locale = useUiStore((s) => s.locale);
  const revision = useUiStore((s) => s.revision);
  const setLocale = useUiStore((s) => s.setLocale);
  const showToast = useUiStore((s) => s.showToast);
  const setPendingImport = useUiStore((s) => s.setPendingImport);
  const bumpRevision = useUiStore((s) => s.bumpRevision);
  const tr = createTranslator(locale);

  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [radiusInput, setRadiusInput] = useState("200");
  const [accuracyInput, setAccuracyInput] = useState("50");
  const [templates, setTemplates] = useState<CatalogTemplate[]>([]);
  const [persistentGranted, setPersistentGranted] = useState<boolean | null>(
    null
  );
  const [storageEngine, setStorageEngine] = useState<"dexie" | "sqlite">(
    "dexie"
  );
  const [busy, setBusy] = useState(false);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const runtime = await getClientRuntime();
      const [s, list] = await Promise.all([
        runtime.repos.settings.get(),
        runtime.repos.catalogTemplates.list()
      ]);
      if (active) {
        setSettings(s);
        setRadiusInput(String(s.defaultCheckinRadiusMeters));
        setAccuracyInput(String(s.defaultAccuracyMeters));
        setTemplates(list);
        setPersistentGranted(runtime.persistentStorageGranted);
        setStorageEngine(runtime.storageEngine);
      }
    })();
    return () => {
      active = false;
    };
  }, [revision]);

  async function handleSaveCheckinDefaults(e: React.FormEvent) {
    e.preventDefault();
    const nextRadius = Number(radiusInput);
    const nextAccuracy = Number(accuracyInput);
    if (
      !Number.isFinite(nextRadius) ||
      nextRadius <= 0 ||
      !Number.isFinite(nextAccuracy) ||
      nextAccuracy <= 0
    ) {
      showToast({ kind: "error", text: "打卡半徑與精度門檻須為大於 0 的數字。" });
      return;
    }
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      const updated = await runtime.repos.settings.update({
        defaultCheckinRadiusMeters: Math.round(nextRadius),
        defaultAccuracyMeters: Math.round(nextAccuracy)
      });
      setSettings(updated);
      setRadiusInput(String(updated.defaultCheckinRadiusMeters));
      setAccuracyInput(String(updated.defaultAccuracyMeters));
      showToast({ kind: "success", text: "已更新預設打卡半徑與精度門檻。" });
    } finally {
      setBusy(false);
    }
  }

  async function handleLocaleChange(nextLocale: Locale) {
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      const updated = await runtime.repos.settings.update({
        uiLocale: nextLocale
      });
      setSettings(updated);
      setLocale(nextLocale);
    } finally {
      setBusy(false);
    }
  }

  async function handleExport() {
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      const exported = await runtime.backupService.exportCollectbox();
      await runtime.backupExportAdapter.exportFile({
        blob: exported.blob,
        bytes: exported.bytes,
        fileName: exported.fileName
      });
      bumpRevision();
      showToast({
        kind: "success",
        text: tr("backup.exportSuccess", { fileName: exported.fileName })
      });
    } catch (error) {
      showToast({ kind: "error", text: formatBackupError(error, tr) });
    } finally {
      setBusy(false);
    }
  }

  async function handleImportSelect(e: React.ChangeEvent<HTMLInputElement>) {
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

  return (
    <div className="space-y-6" data-testid="settings-view">
      <h1 className="text-2xl font-bold text-slate-900">
        {tr("settings.title")}
      </h1>

      <BackupReminderBanner onExport={handleExport} busy={busy} />

      {/* Language Switcher */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">
          {tr("settings.languageSection")}
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          {tr("settings.languageHint")}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {SUPPORTED_LOCALES.map((loc) => (
            <button
              key={loc}
              type="button"
              disabled={busy}
              data-testid={`locale-btn-${loc}`}
              onClick={() => handleLocaleChange(loc)}
              className={`rounded-xl border px-4 py-2 text-sm font-medium ${
                locale === loc
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {LOCALE_LABELS[loc]} ({loc})
            </button>
          ))}
        </div>
      </section>

      {/* Check-in Defaults */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">
          {tr("settings.checkinSection")}
        </h2>
        <ul className="mt-3 space-y-1.5 text-sm text-slate-700">
          <li data-testid="settings-default-radius">
            {tr("settings.defaultRadius", {
              meters: settings?.defaultCheckinRadiusMeters ?? 200
            })}
          </li>
          <li data-testid="settings-default-accuracy">
            {tr("settings.defaultAccuracy", {
              meters: settings?.defaultAccuracyMeters ?? 50
            })}
          </li>
        </ul>

        <form
          onSubmit={handleSaveCheckinDefaults}
          className="mt-4 flex flex-wrap items-end gap-3"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600">
              預設半徑（公尺）
            </label>
            <input
              type="number"
              min={1}
              data-testid="settings-radius-input"
              value={radiusInput}
              onChange={(e) => setRadiusInput(e.target.value)}
              className="mt-1 w-32 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              精度門檻（公尺）
            </label>
            <input
              type="number"
              min={1}
              data-testid="settings-accuracy-input"
              value={accuracyInput}
              onChange={(e) => setAccuracyInput(e.target.value)}
              className="mt-1 w-32 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            data-testid="settings-save-checkin-btn"
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {tr("common.save")}
          </button>
        </form>
      </section>

      {/* Local Storage & Backup */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">
          {tr("settings.storageSection")}
        </h2>
        <p
          data-testid="settings-storage-engine"
          className="mt-2 text-sm text-slate-700"
        >
          {tr(
            storageEngine === "sqlite"
              ? "settings.storageEngineSqlite"
              : "settings.storageEngine",
            {
              version: settings?.schemaVersion ?? 1
            }
          )}
        </p>
        <p
          data-testid="settings-last-backup-at"
          className="mt-1 text-xs text-slate-600"
        >
          {settings?.lastBackupAt
            ? tr("settings.lastBackupAt", {
                value: new Date(settings.lastBackupAt).toLocaleString("zh-TW")
              })
            : tr("settings.lastBackupNever")}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Persistent Storage：
          {persistentGranted === true
            ? "已取得瀏覽器持久儲存授權"
            : persistentGranted === false
              ? "瀏覽器未保證持久儲存，建議定期匯出 .collectbox 備份"
              : "由瀏覽器管理，建議定期匯出 .collectbox 備份"}
        </p>
        <p
          data-testid="settings-pwa-hint"
          className="mt-1 text-xs text-slate-500"
        >
          {tr("settings.pwaHint")}
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            data-testid="settings-export-btn"
            onClick={handleExport}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            {tr("home.exportBackup")}
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="settings-import-btn"
            onClick={() => importInputRef.current?.click()}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            {tr("home.importBackup")}
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".collectbox,.zip"
            data-testid="settings-import-input"
            onChange={handleImportSelect}
            className="hidden"
          />
        </div>
      </section>

      {/* Privacy & Local-First Principles */}
      <section
        data-testid="settings-privacy-section"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h2 className="text-base font-bold text-slate-900">
          {tr("settings.privacySection")}
        </h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-slate-600">
          <li>{tr("settings.privacyLocalOnly")}</li>
          <li>{tr("settings.privacyGpsHonest")}</li>
          <li>{tr("settings.privacyBackupOnly")}</li>
        </ul>
      </section>

      {/* About & Template Provenance */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">
          {tr("settings.aboutSection")}
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          {tr("settings.aboutDesc")}
        </p>

        <div className="mt-4 space-y-3" data-testid="template-attributions">
          {templates.length === 0 ? (
            <p className="text-xs text-slate-500">
              {tr("settings.noTemplates")}
            </p>
          ) : (
            templates.map((tpl) => (
              <div
                key={tpl.id}
                className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-slate-700"
              >
                <div className="font-bold text-slate-900">
                  {tpl.title}（{tpl.templateId}@{tpl.templateVersion}）
                </div>
                <div className="mt-1">來源：{tpl.sourceName}</div>
                <div>授權：{tpl.license}</div>
                <div>出處說明：{tpl.attribution}</div>
                <div>擷取日期：{tpl.retrievedAt}</div>
                {tpl.license === "UNVERIFIED-DEV-ONLY" ? (
                  <div className="mt-1.5 font-semibold text-amber-800">
                    {tr("settings.devSampleWarning")}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
