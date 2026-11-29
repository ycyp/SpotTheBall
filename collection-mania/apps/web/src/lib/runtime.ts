"use client";

import {
  BackupError,
  createBackupService,
  type BackupService
} from "@collection-mania/backup";
import { GpsCheckinError } from "@collection-mania/core";
import {
  createDexieRepositories,
  type DexieRepositories
} from "@collection-mania/database";
import type { MessageKey } from "@collection-mania/i18n";
import {
  CapacitorGeolocationProvider,
  LocationError,
  WebGeolocationProvider,
  type LocationProvider
} from "@collection-mania/location";
import {
  IndexedDbBlobStore,
  createMediaService,
  type MediaService
} from "@collection-mania/media";
import { createUseCases, type UseCases } from "@collection-mania/usecases";
import {
  createBackupFileExportAdapter,
  isCapacitorNativePlatform,
  triggerBrowserDownload,
  type BackupFileExportAdapter
} from "./backup-export-adapter";

export interface ClientRuntime {
  repos: DexieRepositories;
  blobStore: IndexedDbBlobStore;
  mediaService: MediaService;
  locationProvider: LocationProvider;
  useCases: UseCases;
  backupService: BackupService;
  backupExportAdapter: BackupFileExportAdapter;
  isNativePlatform: boolean;
  persistentStorageGranted: boolean | null;
}

let runtimePromise: Promise<ClientRuntime> | null = null;

/**
 * Lazily initializes the client-only Local-First runtime
 * (IndexedDB + Dexie + BlobStore + platform-appropriate Geolocation & Backup Export adapters).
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

      const isNativePlatform = isCapacitorNativePlatform();
      const blobStore = new IndexedDbBlobStore();
      const mediaService = createMediaService({ repos, blobStore });
      const locationProvider: LocationProvider = isNativePlatform
        ? new CapacitorGeolocationProvider()
        : new WebGeolocationProvider();
      const useCases = createUseCases({
        repos,
        mediaService,
        locationProvider
      });
      const backupService = createBackupService({ repos, blobStore });
      const backupExportAdapter = createBackupFileExportAdapter({
        isNative: isNativePlatform
      });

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
        locationProvider,
        useCases,
        backupService,
        backupExportAdapter,
        isNativePlatform,
        persistentStorageGranted
      };
    })();
  }

  return runtimePromise;
}

export function triggerDownload(blob: Blob, fileName: string): void {
  triggerBrowserDownload(blob, fileName);
}

export function formatBackupError(
  error: unknown,
  translate: (
    key: MessageKey,
    params?: Record<string, string | number>
  ) => string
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
      case "MERGE_CONFLICTS":
        return translate("backup.errorMergeConflicts");
      default:
        return error.message;
    }
  }
  return error instanceof Error ? error.message : String(error);
}

export function formatGpsCheckinError(
  error: unknown,
  translate: (
    key: MessageKey,
    params?: Record<string, string | number>
  ) => string
): string {
  if (error instanceof GpsCheckinError) {
    const e = error.eligibility;
    if (error.code === "PLACE_MISSING_COORDINATES") {
      return translate("detail.gpsNoCoords");
    }
    if (e && error.code === "OUT_OF_RADIUS") {
      return translate("detail.gpsErrorOutOfRadius", {
        distance: Math.round(e.distanceMeters),
        radius: Math.round(e.radiusMeters),
        accuracy: Math.round(e.accuracyMeters)
      });
    }
    if (e && error.code === "ACCURACY_TOO_LOW") {
      return translate("detail.gpsErrorAccuracy", {
        accuracy: Math.round(e.accuracyMeters),
        maxAccuracy: Math.round(e.maxAccuracyMeters),
        distance: Math.round(e.distanceMeters)
      });
    }
    if (e && error.code === "ACCURACY_AND_RADIUS_FAILED") {
      return translate("detail.gpsErrorBoth", {
        distance: Math.round(e.distanceMeters),
        radius: Math.round(e.radiusMeters),
        accuracy: Math.round(e.accuracyMeters),
        maxAccuracy: Math.round(e.maxAccuracyMeters)
      });
    }
    return error.message;
  }

  if (error instanceof LocationError) {
    return error.message;
  }

  return error instanceof Error ? error.message : String(error);
}
