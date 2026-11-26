"use client";

import { create } from "zustand";
import {
  DEFAULT_UI_LOCALE,
  type EntryStatus,
  type Locale,
  type UUID
} from "@collection-mania/core";
import type { InspectedCollectbox } from "@collection-mania/backup";

export type AppView = "home" | "entries" | "detail" | "settings";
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

interface UiState {
  view: AppView;
  selectedCollectionId: UUID | null;
  selectedEntryId: UUID | null;
  locale: Locale;
  statusFilter: EntryStatus | "all";
  visitedFilter: VisitedFilter;
  searchQuery: string;
  toast: ToastMessage | null;
  pendingImport: PendingImportState | null;
  revision: number;

  goHome: () => void;
  openCollection: (collectionId: UUID) => void;
  openEntry: (collectionId: UUID, entryId: UUID) => void;
  openSettings: () => void;
  setLocale: (locale: Locale) => void;
  setStatusFilter: (status: EntryStatus | "all") => void;
  setVisitedFilter: (visited: VisitedFilter) => void;
  setSearchQuery: (query: string) => void;
  showToast: (toast: ToastMessage | null) => void;
  setPendingImport: (pending: PendingImportState | null) => void;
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
  locale: DEFAULT_UI_LOCALE,
  statusFilter: "all",
  visitedFilter: "all",
  searchQuery: "",
  toast: null,
  pendingImport: null,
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
  openSettings: () => set({ view: "settings" }),
  setLocale: (locale) => set({ locale }),
  setStatusFilter: (statusFilter) => set({ statusFilter }),
  setVisitedFilter: (visitedFilter) => set({ visitedFilter }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  showToast: (toast) => set({ toast }),
  setPendingImport: (pendingImport) => set({ pendingImport }),
  bumpRevision: () => set((state) => ({ revision: state.revision + 1 }))
}));
