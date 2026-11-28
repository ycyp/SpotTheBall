import {
  LocationError,
  type GeoPosition,
  type GetPositionOptions,
  type LocationProvider
} from "./types.js";

export const DEFAULT_GEOLOCATION_OPTIONS: Readonly<
  Required<GetPositionOptions>
> = {
  enableHighAccuracy: true,
  timeoutMs: 15_000,
  maximumAgeMs: 0
};

export interface GeolocationPositionLike {
  coords: {
    latitude: number;
    longitude: number;
    accuracy: number;
  };
  timestamp?: number;
}

export interface GeolocationErrorLike {
  code: number;
  message?: string;
}

export interface GeolocationLike {
  getCurrentPosition(
    successCallback: (position: GeolocationPositionLike) => void,
    errorCallback?: (error: GeolocationErrorLike) => void,
    options?: PositionOptions
  ): void;
}

export interface WebGeolocationProviderOptions {
  /** Optional injected Geolocation API (defaults to globalThis.navigator?.geolocation). */
  geolocation?: GeolocationLike | null;
  defaultOptions?: GetPositionOptions;
}

function validatePosition(pos: GeolocationPositionLike): GeoPosition {
  const { latitude, longitude, accuracy } = pos.coords;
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
      `Invalid geolocation reading: lat=${latitude}, lng=${longitude}, accuracy=${accuracy}`
    );
  }

  return {
    latitude,
    longitude,
    accuracy,
    ...(pos.timestamp !== undefined ? { timestamp: pos.timestamp } : {})
  };
}

function mapGeolocationError(err: GeolocationErrorLike): LocationError {
  switch (err.code) {
    case 1:
      return new LocationError(
        "PERMISSION_DENIED",
        err.message || "定位權限遭拒絕，請允許定位權限或改用手動補登。",
        err
      );
    case 3:
      return new LocationError(
        "TIMEOUT",
        err.message || "取得 GPS 定位逾時，請重試或改用手動補登。",
        err
      );
    case 2:
    default:
      return new LocationError(
        "POSITION_UNAVAILABLE",
        err.message || "目前無法取得定位訊號，請移動至開闊處重試或改用手動補登。",
        err
      );
  }
}

/**
 * Web Geolocation Adapter backed by `navigator.geolocation`.
 */
export class WebGeolocationProvider implements LocationProvider {
  private readonly injectedGeolocation?: GeolocationLike | null;
  private readonly defaultOptions: Required<GetPositionOptions>;

  constructor(options: WebGeolocationProviderOptions = {}) {
    this.injectedGeolocation = options.geolocation;
    this.defaultOptions = {
      ...DEFAULT_GEOLOCATION_OPTIONS,
      ...options.defaultOptions
    };
  }

  private resolveGeolocation(): GeolocationLike | null {
    if (this.injectedGeolocation !== undefined) {
      return this.injectedGeolocation;
    }
    if (
      typeof globalThis.navigator !== "undefined" &&
      globalThis.navigator.geolocation
    ) {
      return globalThis.navigator.geolocation;
    }
    return null;
  }

  getCurrentPosition(options: GetPositionOptions = {}): Promise<GeoPosition> {
    const geolocation = this.resolveGeolocation();
    if (!geolocation) {
      return Promise.reject(
        new LocationError(
          "UNSUPPORTED",
          "此瀏覽器或裝置不支援定位功能，請改用手動補登。"
        )
      );
    }

    const merged = {
      ...this.defaultOptions,
      ...options
    };

    return new Promise<GeoPosition>((resolve, reject) => {
      geolocation.getCurrentPosition(
        (position) => {
          try {
            resolve(validatePosition(position));
          } catch (error) {
            reject(error);
          }
        },
        (error) => {
          reject(mapGeolocationError(error));
        },
        {
          enableHighAccuracy: merged.enableHighAccuracy,
          timeout: merged.timeoutMs,
          maximumAge: merged.maximumAgeMs
        }
      );
    });
  }
}
