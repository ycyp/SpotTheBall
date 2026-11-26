import { describe, expect, it } from "vitest";
import {
  DEFAULT_ACCURACY_METERS,
  DEFAULT_CHECKIN_RADIUS_METERS,
  createId,
  evaluateCheckinEligibility,
  resolveAccuracyThreshold,
  resolveCheckinRadius,
  resolveRadius
} from "../src/index.js";
import { makeEntry, makeSettings } from "./helpers.js";

describe("Check-in radius & eligibility resolution (Spec v1.2 §8.2)", () => {
  it("resolves radius as entry.checkinRadiusMeters ?? settings.defaultCheckinRadiusMeters ?? 200", () => {
    const defaultEntry = makeEntry();
    const overrideEntry = makeEntry({ checkinRadiusMeters: 500 });
    const customSettings = makeSettings({ defaultCheckinRadiusMeters: 300 });

    expect(resolveRadius(defaultEntry)).toBe(DEFAULT_CHECKIN_RADIUS_METERS);
    expect(resolveCheckinRadius(defaultEntry, customSettings)).toBe(300);
    expect(resolveRadius(overrideEntry, customSettings)).toBe(500);
    expect(resolveRadius(overrideEntry)).toBe(500);
  });

  it("allows two entries sharing the same Place to use different check-in radii", () => {
    const sharedPlaceId = createId();
    const stadiumPassportEntry = makeEntry({
      placeId: sharedPlaceId,
      checkinRadiusMeters: 400
    });
    const tightLandmarkEntry = makeEntry({
      placeId: sharedPlaceId,
      checkinRadiusMeters: 80
    });
    const settings = makeSettings();

    expect(
      evaluateCheckinEligibility({
        distanceMeters: 250,
        accuracyMeters: 20,
        entry: stadiumPassportEntry,
        settings
      }).eligible
    ).toBe(true);

    expect(
      evaluateCheckinEligibility({
        distanceMeters: 250,
        accuracyMeters: 20,
        entry: tightLandmarkEntry,
        settings
      }).eligible
    ).toBe(false);
  });

  it("evaluates distance <= radius and accuracy <= defaultAccuracyMeters (inclusive bounds)", () => {
    const entry = makeEntry();
    expect(resolveAccuracyThreshold()).toBe(DEFAULT_ACCURACY_METERS);

    // Exact boundary passes
    const boundary = evaluateCheckinEligibility({
      distanceMeters: 200,
      accuracyMeters: 50,
      entry
    });
    expect(boundary).toEqual({
      eligible: true,
      withinRadius: true,
      withinAccuracy: true,
      radiusMeters: 200,
      maxAccuracyMeters: 50,
      distanceMeters: 200,
      accuracyMeters: 50
    });

    // Poor GPS accuracy fails even when distance is 0
    const poorAccuracy = evaluateCheckinEligibility({
      distanceMeters: 0,
      accuracyMeters: 51,
      entry
    });
    expect(poorAccuracy.eligible).toBe(false);
    expect(poorAccuracy.withinRadius).toBe(true);
    expect(poorAccuracy.withinAccuracy).toBe(false);

    // Outside radius fails even with great accuracy
    const tooFar = evaluateCheckinEligibility({
      distanceMeters: 201,
      accuracyMeters: 10,
      entry
    });
    expect(tooFar.eligible).toBe(false);
    expect(tooFar.withinRadius).toBe(false);
    expect(tooFar.withinAccuracy).toBe(true);
  });
});
