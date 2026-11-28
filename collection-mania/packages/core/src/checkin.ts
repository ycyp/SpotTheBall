import {
  DEFAULT_ACCURACY_METERS,
  DEFAULT_CHECKIN_RADIUS_METERS
} from "./constants.js";
import { createId } from "./id.js";
import { gpsVisitInputSchema } from "./schemas.js";
import type {
  AppSettings,
  CheckinEligibilityInput,
  CheckinEligibilityResult,
  CollectionEntry,
  GeoPoint,
  GpsCheckinErrorCode,
  GpsVisitInput,
  GpsVisitResult,
  ISODateTime,
  Place,
  Visit
} from "./types.js";

const EARTH_RADIUS_METERS = 6_371_000;

export class GpsCheckinError extends Error {
  readonly code: GpsCheckinErrorCode;
  readonly eligibility?: CheckinEligibilityResult;

  constructor(
    code: GpsCheckinErrorCode,
    message: string,
    eligibility?: CheckinEligibilityResult
  ) {
    super(message);
    this.name = "GpsCheckinError";
    this.code = code;
    if (eligibility !== undefined) {
      this.eligibility = eligibility;
    }
  }
}

function assertValidGeoPoint(point: GeoPoint, label: string): void {
  if (
    !Number.isFinite(point.latitude) ||
    point.latitude < -90 ||
    point.latitude > 90 ||
    !Number.isFinite(point.longitude) ||
    point.longitude < -180 ||
    point.longitude > 180
  ) {
    throw new Error(
      `Invalid coordinates for ${label}: (${point.latitude}, ${point.longitude})`
    );
  }
}

/**
 * Great-circle distance in meters using the Haversine formula.
 */
export function haversineDistanceMeters(from: GeoPoint, to: GeoPoint): number {
  assertValidGeoPoint(from, "from");
  assertValidGeoPoint(to, "to");

  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(to.latitude - from.latitude);
  const dLng = toRad(to.longitude - from.longitude);
  const lat1 = toRad(from.latitude);
  const lat2 = toRad(to.latitude);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);
  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(lat1) * Math.cos(lat2) * sinHalfLng * sinHalfLng;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));

  return EARTH_RADIUS_METERS * c;
}

/**
 * Resolves effective check-in radius in meters per Spec v1.2 §8.2:
 *   entry.checkinRadiusMeters ?? settings.defaultCheckinRadiusMeters ?? 200
 *
 * Radius belongs on CollectionEntry (not Place) so multiple entries sharing a Place
 * can each define their own check-in radius.
 */
export function resolveRadius(
  entry: Pick<CollectionEntry, "checkinRadiusMeters">,
  settings?: Partial<Pick<AppSettings, "defaultCheckinRadiusMeters">>
): number {
  return (
    entry.checkinRadiusMeters ??
    settings?.defaultCheckinRadiusMeters ??
    DEFAULT_CHECKIN_RADIUS_METERS
  );
}

export const resolveCheckinRadius = resolveRadius;

export function resolveAccuracyThreshold(
  settings?: Partial<Pick<AppSettings, "defaultAccuracyMeters">>
): number {
  return settings?.defaultAccuracyMeters ?? DEFAULT_ACCURACY_METERS;
}

/**
 * Pure Spec v1.2 §8.2 check-in rule evaluation:
 *   ok = accuracy <= defaultAccuracyMeters && distance <= radius
 */
export function evaluateCheckinEligibility(
  input: CheckinEligibilityInput
): CheckinEligibilityResult {
  const { distanceMeters, accuracyMeters, entry, settings } = input;
  const radiusMeters = resolveRadius(entry, settings);
  const maxAccuracyMeters = resolveAccuracyThreshold(settings);
  const withinRadius = distanceMeters <= radiusMeters;
  const withinAccuracy = accuracyMeters <= maxAccuracyMeters;

  return {
    eligible: withinRadius && withinAccuracy,
    withinRadius,
    withinAccuracy,
    radiusMeters,
    maxAccuracyMeters,
    distanceMeters,
    accuracyMeters
  };
}

/**
 * Spec v1.2 §4.2 Rule 1 & §8.2:
 * Creates a GPS Visit (checkinMethod="gps") with latitude, longitude, accuracy,
 * and distanceToTarget ONLY when evaluateCheckinEligibility passes.
 *
 * - Throws GpsCheckinError when ineligible, missing Place coordinates, or entry deleted.
 * - NEVER mutates or overwrites CollectionEntry.status (collected / excluded stay intact).
 */
export function markVisitedGps(
  entry: CollectionEntry,
  place: Place | undefined | null,
  input: GpsVisitInput,
  settings?: Partial<
    Pick<AppSettings, "defaultCheckinRadiusMeters" | "defaultAccuracyMeters">
  >
): GpsVisitResult {
  if (entry.deletedAt) {
    throw new GpsCheckinError(
      "ENTRY_DELETED",
      "Cannot record a GPS visit for a soft-deleted entry"
    );
  }

  if (
    !place ||
    place.deletedAt ||
    typeof place.latitude !== "number" ||
    typeof place.longitude !== "number" ||
    !Number.isFinite(place.latitude) ||
    !Number.isFinite(place.longitude)
  ) {
    throw new GpsCheckinError(
      "PLACE_MISSING_COORDINATES",
      "Entry has no active Place with valid latitude/longitude coordinates for GPS check-in"
    );
  }

  const parsed = gpsVisitInputSchema.parse(input);
  const distanceMeters = haversineDistanceMeters(
    { latitude: parsed.latitude, longitude: parsed.longitude },
    { latitude: place.latitude, longitude: place.longitude }
  );

  const eligibility = evaluateCheckinEligibility({
    distanceMeters,
    accuracyMeters: parsed.accuracy,
    entry,
    settings
  });

  if (!eligibility.eligible) {
    let code: GpsCheckinErrorCode;
    let message: string;

    if (!eligibility.withinAccuracy && !eligibility.withinRadius) {
      code = "ACCURACY_AND_RADIUS_FAILED";
      message = `GPS check-in ineligible: distance ${Math.round(eligibility.distanceMeters)}m exceeds radius ${eligibility.radiusMeters}m and accuracy ${Math.round(eligibility.accuracyMeters)}m exceeds ${eligibility.maxAccuracyMeters}m`;
    } else if (!eligibility.withinAccuracy) {
      code = "ACCURACY_TOO_LOW";
      message = `GPS accuracy ${Math.round(eligibility.accuracyMeters)}m exceeds allowed threshold ${eligibility.maxAccuracyMeters}m`;
    } else {
      code = "OUT_OF_RADIUS";
      message = `Distance ${Math.round(eligibility.distanceMeters)}m exceeds check-in radius ${eligibility.radiusMeters}m`;
    }

    throw new GpsCheckinError(code, message, eligibility);
  }

  const now: ISODateTime = parsed.now ?? new Date().toISOString();
  const visitedAt: ISODateTime = parsed.visitedAt ?? now;

  const visit: Visit = {
    id: parsed.id ?? createId(),
    entryId: entry.id,
    visitedAt,
    checkinMethod: "gps",
    latitude: parsed.latitude,
    longitude: parsed.longitude,
    accuracy: parsed.accuracy,
    distanceToTarget: distanceMeters,
    createdAt: now,
    updatedAt: now,
    ...(parsed.timezone !== undefined ? { timezone: parsed.timezone } : {}),
    ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
    ...(parsed.rating !== undefined ? { rating: parsed.rating } : {})
  };

  return {
    entry,
    visit,
    eligibility
  };
}
