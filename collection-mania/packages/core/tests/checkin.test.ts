import { describe, expect, it } from "vitest";
import {
  DEFAULT_ACCURACY_METERS,
  DEFAULT_CHECKIN_RADIUS_METERS,
  GpsCheckinError,
  createId,
  evaluateCheckinEligibility,
  haversineDistanceMeters,
  isUuidV7,
  markVisitedGps,
  projectEntryDisplay,
  resolveAccuracyThreshold,
  resolveCheckinRadius,
  resolveRadius,
  type EntryStatus,
  type Place
} from "../src/index.js";
import { FIXED_NOW, makeEntry, makeSettings } from "./helpers.js";

function makePlace(overrides: Partial<Place> = {}): Place {
  return {
    id: createId(),
    name: "東京巨蛋",
    countryCode: "JP",
    latitude: 35.7056,
    longitude: 139.7519,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides
  };
}

describe("Haversine distance calculation", () => {
  it("returns 0 for identical coordinates", () => {
    const point = { latitude: 35.7056, longitude: 139.7519 };
    expect(haversineDistanceMeters(point, point)).toBe(0);
  });

  it("computes realistic meters between known coordinates (~111m per 0.001 deg latitude)", () => {
    const a = { latitude: 35.7056, longitude: 139.7519 };
    const b = { latitude: 35.7066, longitude: 139.7519 }; // +0.001 deg north ≈ 111.2m
    const dist = haversineDistanceMeters(a, b);
    expect(dist).toBeGreaterThan(108);
    expect(dist).toBeLessThan(115);

    // Tokyo Dome to Meiji Jingu Stadium (~4.67 km)
    const jingu = { latitude: 35.6745, longitude: 139.7172 };
    const domeToJingu = haversineDistanceMeters(a, jingu);
    expect(domeToJingu).toBeGreaterThan(4500);
    expect(domeToJingu).toBeLessThan(4850);
  });
});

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

    const poorAccuracy = evaluateCheckinEligibility({
      distanceMeters: 0,
      accuracyMeters: 51,
      entry
    });
    expect(poorAccuracy.eligible).toBe(false);
    expect(poorAccuracy.withinRadius).toBe(true);
    expect(poorAccuracy.withinAccuracy).toBe(false);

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

describe("markVisitedGps (Spec v1.2 §4.2 & §8.2)", () => {
  it("creates a GPS Visit with coordinates, accuracy, and distanceToTarget when eligible", () => {
    const place = makePlace();
    const entry = makeEntry({ placeId: place.id, status: "not_visited" });

    // ~111m north of Tokyo Dome, accuracy 15m -> within default 200m & 50m
    const result = markVisitedGps(
      entry,
      place,
      {
        latitude: 35.7066,
        longitude: 139.7519,
        accuracy: 15,
        timezone: "Asia/Tokyo",
        notes: "巨蛋正門 GPS 打卡",
        rating: 5,
        now: FIXED_NOW
      },
      makeSettings()
    );

    expect(result.entry).toBe(entry);
    expect(result.entry.status).toBe("not_visited");
    expect(isUuidV7(result.visit.id)).toBe(true);
    expect(result.visit.entryId).toBe(entry.id);
    expect(result.visit.checkinMethod).toBe("gps");
    expect(result.visit.latitude).toBe(35.7066);
    expect(result.visit.longitude).toBe(139.7519);
    expect(result.visit.accuracy).toBe(15);
    expect(result.visit.distanceToTarget).toBeCloseTo(
      result.eligibility.distanceMeters,
      6
    );
    expect(result.visit.distanceToTarget).toBeGreaterThan(100);
    expect(result.visit.distanceToTarget).toBeLessThan(120);
    expect(result.eligibility.eligible).toBe(true);
  });

  it("rejects GPS check-in when too far from target (OUT_OF_RADIUS) with eligibility details", () => {
    const place = makePlace();
    const entry = makeEntry({ placeId: place.id });

    // ~556m north -> outside default 200m
    try {
      markVisitedGps(
        entry,
        place,
        {
          latitude: 35.7106,
          longitude: 139.7519,
          accuracy: 10,
          now: FIXED_NOW
        },
        makeSettings()
      );
      expect.unreachable("Expected OUT_OF_RADIUS error");
    } catch (error) {
      expect(error).toBeInstanceOf(GpsCheckinError);
      const err = error as GpsCheckinError;
      expect(err.code).toBe("OUT_OF_RADIUS");
      expect(err.eligibility?.withinRadius).toBe(false);
      expect(err.eligibility?.withinAccuracy).toBe(true);
      expect(err.eligibility?.radiusMeters).toBe(200);
      expect(err.eligibility?.distanceMeters).toBeGreaterThan(500);
    }
    expect(entry.status).toBe("not_visited");
  });

  it("rejects GPS check-in when accuracy is worse than threshold (ACCURACY_TOO_LOW)", () => {
    const place = makePlace();
    const entry = makeEntry({ placeId: place.id });

    try {
      markVisitedGps(
        entry,
        place,
        {
          latitude: place.latitude!,
          longitude: place.longitude!,
          accuracy: 85,
          now: FIXED_NOW
        },
        makeSettings()
      );
      expect.unreachable("Expected ACCURACY_TOO_LOW error");
    } catch (error) {
      expect(error).toBeInstanceOf(GpsCheckinError);
      const err = error as GpsCheckinError;
      expect(err.code).toBe("ACCURACY_TOO_LOW");
      expect(err.eligibility?.withinAccuracy).toBe(false);
      expect(err.eligibility?.withinRadius).toBe(true);
      expect(err.eligibility?.maxAccuracyMeters).toBe(50);
    }
  });

  it("applies per-Entry checkinRadiusMeters independently for two Entries sharing the same Place", () => {
    const sharedPlace = makePlace();
    const wideEntry = makeEntry({
      placeId: sharedPlace.id,
      checkinRadiusMeters: 600
    });
    const tightEntry = makeEntry({
      placeId: sharedPlace.id,
      checkinRadiusMeters: 100
    });

    // ~333m north -> passes 600m entry, fails 100m entry
    const devicePos = {
      latitude: 35.7086,
      longitude: 139.7519,
      accuracy: 20,
      now: FIXED_NOW
    };

    const wideRes = markVisitedGps(wideEntry, sharedPlace, devicePos);
    expect(wideRes.visit.checkinMethod).toBe("gps");
    expect(wideRes.eligibility.radiusMeters).toBe(600);

    expect(() => markVisitedGps(tightEntry, sharedPlace, devicePos)).toThrow(
      GpsCheckinError
    );
  });

  it.each<EntryStatus>(["not_visited", "planned", "collected", "excluded"])(
    "never overwrites persisted entry.status (%s) when recording a GPS Visit",
    (status) => {
      const place = makePlace();
      const entry = makeEntry({ placeId: place.id, status });

      const result = markVisitedGps(entry, place, {
        latitude: place.latitude!,
        longitude: place.longitude!,
        accuracy: 10,
        now: FIXED_NOW
      });

      expect(result.entry.status).toBe(status);
      if (status === "collected") {
        const display = projectEntryDisplay(result.entry, [result.visit]);
        expect(display.badges).toEqual(["collected", "visited"]);
      }
    }
  );

  it("rejects missing Place coordinates and soft-deleted entries", () => {
    const entry = makeEntry();
    const noCoordsPlace = makePlace({
      latitude: undefined,
      longitude: undefined
    });

    expect(() =>
      markVisitedGps(entry, undefined, {
        latitude: 35.7,
        longitude: 139.7,
        accuracy: 10
      })
    ).toThrow(/coordinates/i);

    expect(() =>
      markVisitedGps(entry, noCoordsPlace, {
        latitude: 35.7,
        longitude: 139.7,
        accuracy: 10
      })
    ).toThrow(/coordinates/i);

    const deletedEntry = makeEntry({ deletedAt: FIXED_NOW });
    expect(() =>
      markVisitedGps(deletedEntry, makePlace(), {
        latitude: 35.7056,
        longitude: 139.7519,
        accuracy: 10
      })
    ).toThrow(GpsCheckinError);
  });
});
