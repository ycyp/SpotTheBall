import {
  DEFAULT_ACCURACY_METERS,
  DEFAULT_CHECKIN_RADIUS_METERS
} from "./constants.js";
import type {
  AppSettings,
  CheckinEligibilityInput,
  CheckinEligibilityResult,
  CollectionEntry
} from "./types.js";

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
