import { Geolocation } from "@capacitor/geolocation";
import {
  LocationError,
  type GeoPosition,
  type GetPositionOptions,
  type LocationProvider
} from "./types.js";
import { DEFAULT_GEOLOCATION_OPTIONS } from "./web-geolocation.js";

export interface CapacitorPositionLike {
  coords: {
    latitude: number;
    longitude: number;
    accuracy: number;
  };
  timestamp?: number;
}

export interface CapacitorPermissionStatusLike {
  location?: string;
  coarseLocation?: string;
}

export interface CapacitorGeolocationPluginLike {
  getCurrentPosition(options?: {
    enableHighAccuracy?: boolean;
    timeout?: number;
    maximumAge?: number;
  }): Promise<CapacitorPositionLike>;
  checkPermissions?(): Promise<CapacitorPermissionStatusLike>;
  requestPermissions?(): Promise<CapacitorPermissionStatusLike>;
}

export interface CapacitorGeolocationProviderOptions {
  /** Optional injected plugin for unit testing (defaults to `@capacitor/geolocation` Geolocation). */
  plugin?: CapacitorGeolocationPluginLike | null;
  defaultOptions?: GetPositionOptions;
}

function validateCapacitorPosition(pos: CapacitorPositionLike): GeoPosition {
  const latitude = pos?.coords?.latitude;
  const longitude = pos?.coords?.longitude;
  const accuracy = pos?.coords?.accuracy;

  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180 ||
    !Number.isFinite(accuracy) ||
    accuracy < 0
  ) {
    throw new LocationError(
      "INVALID_COORDINATES",
      `Invalid Capacitor geolocation reading: lat=${String(latitude)}, lng=${String(longitude)}, accuracy=${String(accuracy)}`
    );
  }

  return {
    latitude,
    longitude,
    accuracy,
    ...(pos.timestamp !== undefined ? { timestamp: pos.timestamp } : {})
  };
}

function isGrantedPermission(status?: CapacitorPermissionStatusLike): boolean {
  if (!status) {
    return true;
  }
  return status.location === "granted" || status.coarseLocation === "granted";
}

function mapCapacitorError(error: unknown): LocationError {
  if (error instanceof LocationError) {
    return error;
  }

  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === "object" &&
          error !== null &&
          "message" in error &&
          typeof (error as { message?: unknown }).message === "string"
        ? (error as { message: string }).message
        : String(error);

  const normalized = rawMessage.toLowerCase();

  if (
    normalized.includes("denied") ||
    normalized.includes("permission") ||
    normalized.includes("unauthorized")
  ) {
    return new LocationError(
      "PERMISSION_DENIED",
      "定位權限遭拒絕，請在系統設定允許定位權限或改用手動補登。",
      error
    );
  }

  if (normalized.includes("timeout") || normalized.includes("timed out")) {
    return new LocationError(
      "TIMEOUT",
      "取得 GPS 定位逾時，請重試或改用手動補登。",
      error
    );
  }

  if (
    normalized.includes("not implemented") ||
    normalized.includes("unsupported") ||
    normalized.includes("unavailable on web")
  ) {
    return new LocationError(
      "UNSUPPORTED",
      "此裝置不支援原生定位外掛，請改用手動補登。",
      error
    );
  }

  return new LocationError(
    "POSITION_UNAVAILABLE",
    "目前無法取得原生 GPS 定位訊號，請移動至開闊處重試或改用手動補登。",
    error
  );
}

/**
 * Native Capacitor Geolocation Adapter implementing `LocationProvider`.
 * Only this module in `@collection-mania/location` imports `@capacitor/geolocation`.
 */
export class CapacitorGeolocationProvider implements LocationProvider {
  private readonly injectedPlugin?: CapacitorGeolocationPluginLike | null;
  private readonly defaultOptions: Required<GetPositionOptions>;

  constructor(options: CapacitorGeolocationProviderOptions = {}) {
    this.injectedPlugin = options.plugin;
    this.defaultOptions = {
      ...DEFAULT_GEOLOCATION_OPTIONS,
      ...options.defaultOptions
    };
  }

  private resolvePlugin(): CapacitorGeolocationPluginLike | null {
    if (this.injectedPlugin !== undefined) {
      return this.injectedPlugin;
    }
    return Geolocation ?? null;
  }

  async getCurrentPosition(
    options: GetPositionOptions = {}
  ): Promise<GeoPosition> {
    const plugin = this.resolvePlugin();
    if (!plugin) {
      throw new LocationError(
        "UNSUPPORTED",
        "此裝置不支援原生定位外掛，請改用手動補登。"
      );
    }

    const merged = {
      ...this.defaultOptions,
      ...options
    };

    try {
      if (typeof plugin.checkPermissions === "function") {
        let perm = await plugin.checkPermissions();
        if (!isGrantedPermission(perm)) {
          if (typeof plugin.requestPermissions === "function") {
            perm = await plugin.requestPermissions();
          }
          if (!isGrantedPermission(perm)) {
            throw new LocationError(
              "PERMISSION_DENIED",
              "定位權限遭拒絕，請在系統設定允許定位權限或改用手動補登。"
            );
          }
        }
      }

      const pos = await plugin.getCurrentPosition({
        enableHighAccuracy: merged.enableHighAccuracy,
        timeout: merged.timeoutMs,
        maximumAge: merged.maximumAgeMs
      });

      return validateCapacitorPosition(pos);
    } catch (error) {
      throw mapCapacitorError(error);
    }
  }
}
