"use client";

import { useEffect, useRef, useState } from "react";
import {
  ENTRY_STATUSES,
  type EntryStatus,
  type Media,
  type UUID
} from "@collection-mania/core";
import { createTranslator } from "@collection-mania/i18n";
import type { EntryDetail } from "@collection-mania/usecases";
import { formatGpsCheckinError, getClientRuntime } from "@/lib/runtime";
import { formatVisitedAtWithOffset } from "@/lib/visited-at-label";
import { useUiStore } from "@/lib/ui-store";
import { StatusBadges } from "./StatusBadges";

export function EntryDetailView() {
  const locale = useUiStore((s) => s.locale);
  const collectionId = useUiStore((s) => s.selectedCollectionId);
  const entryId = useUiStore((s) => s.selectedEntryId);
  const revision = useUiStore((s) => s.revision);
  const openCollection = useUiStore((s) => s.openCollection);
  const showToast = useUiStore((s) => s.showToast);
  const bumpRevision = useUiStore((s) => s.bumpRevision);
  const tr = createTranslator(locale);

  const [detail, setDetail] = useState<EntryDetail | null>(null);
  const [libraryMedia, setLibraryMedia] = useState<Media[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Record<UUID, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [visitNotes, setVisitNotes] = useState("");
  const [visitRating, setVisitRating] = useState("");
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsChecking, setGpsChecking] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editRadius, setEditRadius] = useState("");
  const [selectedExistingMediaId, setSelectedExistingMediaId] = useState("");
  const [confirmDeleteEntry, setConfirmDeleteEntry] = useState(false);

  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!entryId) {
      return;
    }
    let active = true;
    const createdUrls: string[] = [];

    (async () => {
      setLoading(true);
      try {
        const runtime = await getClientRuntime();
        const [fetched, allMedia] = await Promise.all([
          runtime.useCases.entries.getEntryDetail(entryId),
          runtime.repos.media.list()
        ]);

        if (!active) {
          return;
        }

        setDetail(fetched ?? null);
        setLibraryMedia(allMedia);

        if (fetched) {
          setEditTitle(fetched.entry.title);
          setEditDescription(fetched.entry.description ?? "");
          setEditRadius(
            fetched.entry.checkinRadiusMeters !== undefined
              ? String(fetched.entry.checkinRadiusMeters)
              : ""
          );

          const nextUrls: Record<UUID, string> = {};
          for (const item of fetched.media) {
            const loaded = await runtime.useCases.media.getPhotoBlob(
              item.media.id
            );
            if (loaded && active) {
              const url = URL.createObjectURL(loaded.blob);
              createdUrls.push(url);
              nextUrls[item.media.id] = url;
            }
          }
          if (active) {
            setPhotoUrls(nextUrls);
          }
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      for (const url of createdUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [entryId, revision]);

  if (!collectionId || !entryId) {
    return null;
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        {tr("common.loading")}
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm text-slate-600">找不到此項目。</p>
        <button
          type="button"
          onClick={() => openCollection(collectionId)}
          className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white"
        >
          {tr("common.back")}
        </button>
      </div>
    );
  }

  const linkedMediaIds = new Set(detail.media.map((m) => m.media.id));
  const linkableMedia = libraryMedia.filter((m) => !linkedMediaIds.has(m.id));

  async function handleStatusChange(nextStatus: EntryStatus) {
    if (!entryId) return;
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      await runtime.useCases.entries.setEntryStatus(entryId, nextStatus);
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

  async function recordManualVisit() {
    if (!entryId) return;
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      const parsedRating = visitRating ? Number(visitRating) : undefined;
      await runtime.useCases.visits.markVisitedManual(entryId, {
        notes: visitNotes.trim() || undefined,
        rating:
          parsedRating && parsedRating >= 1 && parsedRating <= 5
            ? parsedRating
            : undefined
      });
      setVisitNotes("");
      setVisitRating("");
      setGpsError(null);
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

  async function handleMarkVisitedManual(e: React.FormEvent) {
    e.preventDefault();
    await recordManualVisit();
  }

  async function handleMarkVisitedGps() {
    if (!entryId) return;
    setBusy(true);
    setGpsChecking(true);
    setGpsError(null);
    try {
      const runtime = await getClientRuntime();
      const parsedRating = visitRating ? Number(visitRating) : undefined;
      const result = await runtime.useCases.visits.markVisitedGps(entryId, {
        notes: visitNotes.trim() || undefined,
        rating:
          parsedRating && parsedRating >= 1 && parsedRating <= 5
            ? parsedRating
            : undefined
      });
      setVisitNotes("");
      setVisitRating("");
      bumpRevision();
      showToast({
        kind: "success",
        text: tr("detail.gpsSuccess", {
          distance: Math.round(result.eligibility.distanceMeters),
          accuracy: Math.round(result.eligibility.accuracyMeters)
        })
      });
    } catch (error) {
      setGpsError(formatGpsCheckinError(error, tr));
    } finally {
      setGpsChecking(false);
      setBusy(false);
    }
  }

  async function handleDeleteVisit(visitId: UUID) {
    setBusy(true);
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
      setBusy(false);
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !entryId) {
      return;
    }

    if (!file.type.startsWith("image/")) {
      showToast({ kind: "error", text: tr("detail.photoOnlyError") });
      return;
    }

    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      const bytes = new Uint8Array(await file.arrayBuffer());
      await runtime.useCases.media.attachPhotoToEntry(entryId, {
        data: bytes,
        mimeType: file.type,
        kind: "photo"
      });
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

  async function handleLinkExistingPhoto() {
    if (!entryId || !selectedExistingMediaId) {
      return;
    }
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      await runtime.useCases.media.linkExistingMediaToEntry(
        entryId,
        selectedExistingMediaId
      );
      setSelectedExistingMediaId("");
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

  async function handleDetachPhoto(entryMediaId: UUID) {
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      await runtime.useCases.media.detachMediaFromEntry(entryMediaId);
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

  async function handleSaveNotes(e: React.FormEvent) {
    e.preventDefault();
    if (!entryId || !editTitle.trim()) {
      return;
    }
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      const parsedRadius = editRadius.trim() ? Number(editRadius.trim()) : null;
      await runtime.useCases.entries.updateEntry(entryId, {
        title: editTitle.trim(),
        description: editDescription.trim() || null,
        checkinRadiusMeters:
          parsedRadius !== null &&
          Number.isFinite(parsedRadius) &&
          parsedRadius > 0
            ? parsedRadius
            : null
      });
      bumpRevision();
      showToast({ kind: "success", text: "已儲存項目設定。" });
    } catch (error) {
      showToast({
        kind: "error",
        text: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteEntry() {
    if (!entryId || !collectionId) return;
    setBusy(true);
    try {
      const runtime = await getClientRuntime();
      await runtime.useCases.entries.deleteEntry(entryId);
      setConfirmDeleteEntry(false);
      openCollection(collectionId);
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
    <div className="space-y-6" data-testid="entry-detail-view">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <button
              type="button"
              data-testid="back-to-entries-btn"
              onClick={() => openCollection(collectionId)}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              ← {tr("common.back")}
            </button>
            <h1
              data-testid="detail-entry-title"
              className="mt-1 text-2xl font-bold text-slate-900"
            >
              {detail.entry.title}
            </h1>
            {detail.place ? (
              <p className="mt-0.5 text-xs text-slate-500">
                地點：{detail.place.name}
                {detail.place.countryCode ? ` (${detail.place.countryCode})` : ""}
              </p>
            ) : null}
            <div className="mt-3">
              <StatusBadges display={detail.display} locale={locale} />
            </div>
          </div>

          <button
            type="button"
            data-testid="delete-entry-btn"
            onClick={() => setConfirmDeleteEntry(true)}
            className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
          >
            {tr("detail.deleteEntry")}
          </button>
        </div>
      </div>

      {/* Persisted EntryStatus selector (STRICTLY 4 values, NO "visited") */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">
          {tr("detail.statusSection")}
        </h2>
        <p className="mt-1 text-xs text-slate-500">{tr("detail.statusHint")}</p>
        <div
          className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4"
          data-testid="persisted-status-group"
        >
          {ENTRY_STATUSES.map((st) => {
            const active = detail.entry.status === st;
            return (
              <button
                key={st}
                type="button"
                disabled={busy}
                data-testid={`status-btn-${st}`}
                onClick={() => handleStatusChange(st)}
                className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                  active
                    ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {tr(`status.${st}`)}
              </button>
            );
          })}
        </div>
      </section>

      {/* GPS & Manual Visit Section (Spec v1.2 §8.3: honest GPS, never overwrite status) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            {tr("detail.visitSection")}（{detail.visits.length}）
          </h2>
          <span className="text-xs text-slate-500">
            {tr("detail.effectiveRadius", {
              radius: detail.effectiveCheckinRadiusMeters
            })}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {tr("detail.gpsCheckinHint")}
        </p>

        <form
          onSubmit={handleMarkVisitedManual}
          className="mt-3 flex flex-col gap-2"
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              data-testid="visit-notes-input"
              value={visitNotes}
              onChange={(e) => setVisitNotes(e.target.value)}
              placeholder={tr("detail.visitNotesPlaceholder")}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              data-testid="visit-rating-select"
              value={visitRating}
              onChange={(e) => setVisitRating(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">{tr("detail.visitRatingLabel")}</option>
              <option value="5">★★★★★ (5)</option>
              <option value="4">★★★★ (4)</option>
              <option value="3">★★★ (3)</option>
              <option value="2">★★ (2)</option>
              <option value="1">★ (1)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              data-testid="mark-visited-gps-btn"
              onClick={handleMarkVisitedGps}
              className="rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {gpsChecking ? tr("detail.gpsChecking") : tr("detail.gpsCheckinBtn")}
            </button>

            <button
              type="submit"
              disabled={busy}
              data-testid="mark-visited-manual-btn"
              className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {tr("detail.markVisitedBtn")}
            </button>
          </div>
        </form>

        {gpsError ? (
          <div
            data-testid="gps-checkin-error"
            className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900"
          >
            <span>{gpsError}</span>
            <button
              type="button"
              disabled={busy}
              data-testid="gps-fallback-manual-btn"
              onClick={recordManualVisit}
              className="shrink-0 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
            >
              {tr("detail.gpsSwitchToManual")}
            </button>
          </div>
        ) : null}

        <div className="mt-4 space-y-2" data-testid="visit-list">
          {detail.visits.length === 0 ? (
            <p className="text-sm text-slate-500">{tr("detail.noVisits")}</p>
          ) : (
            detail.visits.map((visit) => (
              <div
                key={visit.id}
                data-testid={`visit-row-${visit.id}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3"
              >
                <div className="text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {formatVisitedAtWithOffset(visit.visitedAt)}
                    </span>
                    <span
                      data-testid={`visit-method-${visit.id}`}
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        visit.checkinMethod === "gps"
                          ? "bg-teal-100 text-teal-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {visit.checkinMethod === "manual"
                        ? tr("detail.visitMethodManual")
                        : tr("detail.visitMethodGps")}
                    </span>
                    {visit.checkinMethod === "gps" &&
                    visit.distanceToTarget !== undefined ? (
                      <span
                        data-testid={`visit-distance-${visit.id}`}
                        className="text-xs text-slate-500"
                      >
                        {tr("detail.visitDistance", {
                          meters: Math.round(visit.distanceToTarget)
                        })}
                      </span>
                    ) : null}
                    {visit.checkinMethod === "gps" &&
                    visit.accuracy !== undefined ? (
                      <span
                        data-testid={`visit-accuracy-${visit.id}`}
                        className="text-xs text-slate-500"
                      >
                        {tr("detail.visitAccuracy", {
                          meters: Math.round(visit.accuracy)
                        })}
                      </span>
                    ) : null}
                    {visit.rating ? (
                      <span className="text-xs font-medium text-amber-600">
                        {"★".repeat(visit.rating)}
                      </span>
                    ) : null}
                  </div>
                  {visit.notes ? (
                    <p className="mt-1 text-xs text-slate-600">{visit.notes}</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  data-testid={`delete-visit-btn-${visit.id}`}
                  onClick={() => handleDeleteVisit(visit.id)}
                  className="shrink-0 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                >
                  {tr("detail.deleteVisit")}
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Photos Section */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">
            {tr("detail.photoSection")}（{detail.media.length}）
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              data-testid="upload-photo-btn"
              onClick={() => photoInputRef.current?.click()}
              className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              + {tr("detail.uploadPhoto")}
            </button>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              data-testid="upload-photo-input"
              onChange={handlePhotoUpload}
              className="hidden"
            />
          </div>
        </div>

        {linkableMedia.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select
              data-testid="link-existing-photo-select"
              value={selectedExistingMediaId}
              onChange={(e) => setSelectedExistingMediaId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="">選擇本機既有照片以共用關聯…</option>
              {linkableMedia.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.storageKey} ({m.sizeBytes} bytes)
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || !selectedExistingMediaId}
              data-testid="link-existing-photo-btn"
              onClick={handleLinkExistingPhoto}
              className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
            >
              {tr("detail.linkExistingPhoto")}
            </button>
          </div>
        ) : null}

        {detail.media.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">{tr("detail.noPhotos")}</p>
        ) : (
          <div
            className="mt-4 grid gap-4 sm:grid-cols-2 md:grid-cols-3"
            data-testid="entry-photo-grid"
          >
            {detail.media.map(({ link, media }) => (
              <div
                key={link.id}
                data-testid={`photo-card-${media.id}`}
                className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
              >
                {photoUrls[media.id] ? (
                  <img
                    src={photoUrls[media.id]}
                    alt={media.storageKey}
                    data-testid={`photo-img-${media.id}`}
                    className="h-44 w-full object-cover"
                  />
                ) : (
                  <div className="flex h-44 items-center justify-center text-xs text-slate-400">
                    載入圖片中…
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 p-2.5">
                  <span
                    className="truncate text-xs text-slate-600"
                    title={media.storageKey}
                  >
                    {media.storageKey}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDetachPhoto(link.id)}
                    className="shrink-0 text-xs font-medium text-rose-600 hover:underline"
                  >
                    {tr("detail.removePhoto")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Notes & Entry-level Check-in Radius */}
      <form
        onSubmit={handleSaveNotes}
        className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            {tr("detail.notesSection")}
          </h2>
          <span className="text-xs font-medium text-slate-500">
            {tr("detail.effectiveRadius", {
              radius: detail.effectiveCheckinRadiusMeters
            })}
          </span>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600">
            {tr("entries.fieldTitle")}
          </label>
          <input
            type="text"
            required
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600">
            {tr("entries.fieldDescription")}
          </label>
          <textarea
            rows={3}
            data-testid="detail-notes-textarea"
            value={editDescription}
            onChange={(e) => setEditDescription(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600">
            自訂打卡半徑（公尺，存放於項目層級，留空採用全域預設）
          </label>
          <input
            type="number"
            min={1}
            value={editRadius}
            onChange={(e) => setEditRadius(e.target.value)}
            placeholder="200"
            className="mt-1 w-40 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={busy}
          data-testid="save-entry-notes-btn"
          className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {tr("common.save")}
        </button>
      </form>

      {confirmDeleteEntry ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4"
          data-testid="delete-entry-modal"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">
              {tr("detail.deleteEntry")}
            </h2>
            <p className="text-sm text-slate-600">
              {tr("detail.deleteEntryConfirm", { title: detail.entry.title })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteEntry(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                {tr("common.cancel")}
              </button>
              <button
                type="button"
                disabled={busy}
                data-testid="confirm-delete-entry-btn"
                onClick={handleDeleteEntry}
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
