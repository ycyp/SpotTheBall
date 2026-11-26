"use client";

import {
  BackupError,
  createBackupService,
  type BackupService
} from "@collection-mania/backup";
import {
  createDexieRepositories,
  type DexieRepositories
} from "@collection-mania/database";
import type { MessageKey } from "@collection-mania/i18n";
import {
  IndexedDbBlobStore,
  createMediaService,
  type MediaService
} from "@collection-mania/media";
import { createUseCases, type UseCases } from "@collection-mania/usecases";

export interface ClientRuntime {
  repos: DexieRepositories;
  blobStore: IndexedDbBlobStore;
  mediaService: MediaService;
  useCases: UseCases;
  backupService: BackupService;
  persistentStorageGranted: boolean | null;
}

let runtimePromise: Promise<ClientRuntime> | null = null;

/**
 * Lazily initializes the client-only Local-First runtime (IndexedDB + Dexie + BlobStore).
 * Never invoked during static export prerender.
 */
export function getClientRuntime(): Promise<ClientRuntime> {
  if (typeof window === "undefined") {
    return Promise.reject(
      new Error("ClientRuntime can only be initialized in the browser")
    );
  }

  if (!runtimePromise) {
    runtimePromise = (async () => {
      const repos = createDexieRepositories();
      await repos.initialize();

      const blobStore = new IndexedDbBlobStore();
      const mediaService = createMediaService({ repos, blobStore });
      const useCases = createUseCases({ repos, mediaService });
      const backupService = createBackupService({ repos, blobStore });

      let persistentStorageGranted: boolean | null = null;
      try {
        if (navigator.storage?.persist) {
          persistentStorageGranted = await navigator.storage.persist();
        }
      } catch {
        persistentStorageGranted = null;
      }

      return {
        repos,
        blobStore,
        mediaService,
        useCases,
        backupService,
        persistentStorageGranted
      };
    })();
  }

  return runtimePromise;
}

export function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatBackupError(
  error: unknown,
  translate: (key: MessageKey, params?: Record<string, string | number>) => string
): string {
  if (error instanceof BackupError) {
    switch (error.code) {
      case "NEWER_SCHEMA_UNSUPPORTED":
        return translate("backup.errorNewerSchema");
      case "OLDER_SCHEMA_UNSUPPORTED":
        return translate("backup.errorOlderSchema");
      case "CHECKSUM_MISMATCH":
      case "MISSING_CHECKSUMS":
      case "INVALID_CHECKSUMS":
      case "MEDIA_SHA256_MISMATCH":
      case "UNEXPECTED_ARCHIVE_FILE":
        return translate("backup.errorChecksum");
      case "INTEGRITY_FAILED":
        return translate("backup.errorIntegrity", { detail: error.message });
      default:
        return error.message;
    }
  }
  return error instanceof Error ? error.message : String(error);
}
