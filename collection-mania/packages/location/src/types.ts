export interface GeoPosition {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp?: number;
}

export interface GetPositionOptions {
  enableHighAccuracy?: boolean;
  timeoutMs?: number;
  maximumAgeMs?: number;
}

export type LocationErrorCode =
  | "UNSUPPORTED"
  | "PERMISSION_DENIED"
  | "POSITION_UNAVAILABLE"
  | "TIMEOUT"
  | "INVALID_COORDINATES";

export class LocationError extends Error {
  readonly code: LocationErrorCode;

  constructor(code: LocationErrorCode, message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "LocationError";
    this.code = code;
  }
}

/**
 * Platform-agnostic location provider contract.
 * Web implements via navigator.geolocation; Capacitor/native can implement separately later.
 * Must NOT import Capacitor or Dexie.
 */
export interface LocationProvider {
  getCurrentPosition(options?: GetPositionOptions): Promise<GeoPosition>;
}
