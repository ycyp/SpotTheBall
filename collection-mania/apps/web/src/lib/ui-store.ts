"use client";

import { create } from "zustand";
import {
  DEFAULT_UI_LOCALE,
  type EntryStatus,
  type Locale,
  type UUID
} from "@collection-mania/core";
import type { InspectedCollectbox } from "@collection-mania/backup";

export type AppView =
  | "home"
  | "entries"
  | "detail"
  | "map"
  | "timeline"
  | "settings";

export type VisitedFilter = "all" | "visited" | "unvisited";

export interface ToastMessage {
  kind: "success" | "error" | "info";
  text: string;
}

export interface PendingImportState {
  fileName: string;
  bytes: Uint8Array;
  inspected?: InspectedCollectbox;
  error?: string;
}

export interface MapFocusTarget {
  entryId: UUID;
  collectionId: UUID;
  latitude: number;
  longitude: number;
  title: string;
}

interface UiState {
  view: AppView;
  selectedCollectionId: UUID | null;
  selectedEntryId: UUID | null;
  mapCollectionId: UUID | null;
  mapFocus: MapFocusTarget | null;
  locale: Locale;
  statusFilter: EntryStatus | "all";
  visitedFilter: VisitedFilter;
  searchQuery: string;
  toast: ToastMessage | null;
  pendingImport: PendingImportState | null;
  /** Session-only UI flag for "稍後再說" on backup reminder banner (never persisted to DB). */
  backupReminderDismissed: boolean;
  revision: number;

  goHome: () => void;
  openCollection: (collectionId: UUID) => void;
  openEntry: (collectionId: UUID, entryId: UUID) => void;
  openGlobalMap: () => void;
  openCollectionMap: (collectionId: UUID) => void;
  openMapFocusedOn: (target: MapFocusTarget) => void;
  setMapCollectionId: (collectionId: UUID | null) => void;
  clearMapFocus: () => void;
  openTimeline: () => void;
  openSettings: () => void;
  setLocale: (locale: Locale) => void;
  setStatusFilter: (status: EntryStatus | "all") => void;
  setVisitedFilter: (visited: VisitedFilter) => void;
  setSearchQuery: (query: string) => void;
  showToast: (toast: ToastMessage | null) => void;
  setPendingImport: (pending: PendingImportState | null) => void;
  dismissBackupReminder: () => void;
  bumpRevision: () => void;
}

/**
 * Zustand store strictly for UI state (ARCHITECTURE.md §9).
 * All business records remain authoritative in IndexedDB via Repositories/UseCases.
 */
export const useUiStore = create<UiState>((set) => ({
  view: "home",
  selectedCollectionId: null,
  selectedEntryId: null,
  mapCollectionId: null,
  mapFocus: null,
  locale: DEFAULT_UI_LOCALE,
  statusFilter: "all",
  visitedFilter: "all",
  searchQuery: "",
  toast: null,
  pendingImport: null,
  backupReminderDismissed: false,
  revision: 0,

  goHome: () =>
    set({
      view: "home",
      selectedCollectionId: null,
      selectedEntryId: null
    }),
  openCollection: (collectionId) =>
    set({
      view: "entries",
      selectedCollectionId: collectionId,
      selectedEntryId: null,
      statusFilter: "all",
      visitedFilter: "all",
      searchQuery: ""
    }),
  openEntry: (collectionId, entryId) =>
    set({
      view: "detail",
      selectedCollectionId: collectionId,
      selectedEntryId: entryId
    }),
  openGlobalMap: () =>
    set({
      view: "map",
      mapCollectionId: null,
      mapFocus: null,
      statusFilter: "all",
      visitedFilter: "all",
      searchQuery: ""
    }),
  openCollectionMap: (collectionId) =>
    set({
      view: "map",
      selectedCollectionId: collectionId,
      mapCollectionId: collectionId,
      mapFocus: null,
      statusFilter: "all",
      visitedFilter: "all",
      searchQuery: ""
    }),
  openMapFocusedOn: (target) =>
    set({
      view: "map",
      mapCollectionId: null,
      mapFocus: target,
      statusFilter: "all",
      visitedFilter: "all",
      searchQuery: ""
    }),
  setMapCollectionId: (mapCollectionId) =>
    set({ mapCollectionId, mapFocus: null }),
  clearMapFocus: () => set({ mapFocus: null }),
  openTimeline: () => set({ view: "timeline" }),
  openSettings: () => set({ view: "settings" }),
  setLocale: (locale) => set({ locale }),
  setStatusFilter: (statusFilter) => set({ statusFilter }),
  setVisitedFilter: (visitedFilter) => set({ visitedFilter }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  showToast: (toast) => set({ toast }),
  setPendingImport: (pendingImport) => set({ pendingImport }),
  dismissBackupReminder: () => set({ backupReminderDismissed: true }),
  bumpRevision: () => set((state) => ({ revision: state.revision + 1 }))
}));
