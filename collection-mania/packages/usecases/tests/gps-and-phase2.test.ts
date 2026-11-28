import { describe, expect, it, vi } from "vitest";
import { GpsCheckinError } from "@collection-mania/core";
import {
  LocationError,
  type GeoPosition,
  type LocationProvider
} from "@collection-mania/location";
import { FIXED_NOW, setupUseCasesEnv } from "./helpers.js";

function makeFakeProvider(
  positionOrError: GeoPosition | Error
): LocationProvider & { getCurrentPosition: ReturnType<typeof vi.fn> } {
  const getCurrentPosition = vi.fn(async () => {
    if (positionOrError instanceof Error) {
      throw positionOrError;
    }
    return positionOrError;
  });
  return { getCurrentPosition };
}

describe("Phase 2 GPS Check-in, Mappable Entries & Visit Timeline (Spec §5.2, §5.6, §8)", () => {
  it("records a GPS Visit when distance & accuracy are eligible without mutating Entry.status", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "日本職棒球場",
        collectionType: "curated",
        now: FIXED_NOW
      });
      const place = await env.useCases.places.createPlace({
        name: "東京巨蛋",
        countryCode: "JP",
        latitude: 35.7056,
        longitude: 139.7519,
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        placeId: place.id,
        title: "東京巨蛋",
        status: "collected",
        now: FIXED_NOW
      });

      // ~111m north, accuracy 12m -> passes default 200m radius & 50m accuracy
      const provider = makeFakeProvider({
        latitude: 35.7066,
        longitude: 139.7519,
        accuracy: 12
      });

      const result = await env.useCases.visits.markVisitedGps(entry.id, {
        locationProvider: provider,
        notes: "場外 GPS 打卡",
        rating: 5,
        now: FIXED_NOW
      });

      expect(result.visit.checkinMethod).toBe("gps");
      expect(result.visit.latitude).toBe(35.7066);
      expect(result.visit.longitude).toBe(139.7519);
      expect(result.visit.accuracy).toBe(12);
      expect(result.visit.distanceToTarget).toBeGreaterThan(100);
      expect(result.visit.distanceToTarget).toBeLessThan(120);
      expect(result.eligibility.eligible).toBe(true);

      // Persisted status="collected" MUST NOT be overwritten
      expect(result.entry.status).toBe("collected");
      expect(result.display.isCollected).toBe(true);
      expect(result.display.isVisited).toBe(true);
      expect(result.display.badges).toEqual(["collected", "visited"]);

      const persisted = await env.repos.entries.getById(entry.id);
      expect(persisted?.status).toBe("collected");
    } finally {
      await env.cleanup();
    }
  });

  it("rejects GPS check-in when too far or poor accuracy (writes NO Visit) and allows manual fallback", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "日本百名城",
        collectionType: "curated",
        now: FIXED_NOW
      });
      const place = await env.useCases.places.createPlace({
        name: "松江城",
        latitude: 35.4751,
        longitude: 133.0507,
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        placeId: place.id,
        title: "松江城",
        status: "planned",
        now: FIXED_NOW
      });

      // Too far (~1.1 km north)
      const farProvider = makeFakeProvider({
        latitude: 35.4851,
        longitude: 133.0507,
        accuracy: 10
      });
      await expect(
        env.useCases.visits.markVisitedGps(entry.id, {
          locationProvider: farProvider
        })
      ).rejects.toMatchObject({
        name: "GpsCheckinError",
        code: "OUT_OF_RADIUS"
      });

      // Poor accuracy (80m > 50m)
      const inaccurateProvider = makeFakeProvider({
        latitude: 35.4751,
        longitude: 133.0507,
        accuracy: 80
      });
      await expect(
        env.useCases.visits.markVisitedGps(entry.id, {
          locationProvider: inaccurateProvider
        })
      ).rejects.toMatchObject({
        name: "GpsCheckinError",
        code: "ACCURACY_TOO_LOW"
      });

      // No Visit was written and status stayed "planned"
      expect(await env.useCases.visits.listVisitsByEntry(entry.id)).toHaveLength(
        0
      );
      expect((await env.repos.entries.getById(entry.id))?.status).toBe(
        "planned"
      );

      // User falls back to manual check-in seamlessly
      const manual = await env.useCases.visits.markVisitedManual(entry.id, {
        notes: "定位訊號不佳改手動補登",
        now: FIXED_NOW
      });
      expect(manual.visit.checkinMethod).toBe("manual");
      expect(manual.entry.status).toBe("planned");
      expect(manual.display.isVisited).toBe(true);
    } finally {
      await env.cleanup();
    }
  });

  it("rejects GPS check-in immediately when Entry has no Place or Place has no coordinates", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "模型與地點",
        collectionType: "inventory",
        now: FIXED_NOW
      });

      const noPlaceEntry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "鋼彈模型（無地點）",
        now: FIXED_NOW
      });

      const placeWithoutCoords = await env.useCases.places.createPlace({
        name: "未填座標場館",
        now: FIXED_NOW
      });
      const noCoordEntry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        placeId: placeWithoutCoords.id,
        title: "無座標項目",
        now: FIXED_NOW
      });

      const provider = makeFakeProvider({
        latitude: 35.7056,
        longitude: 139.7519,
        accuracy: 5
      });

      await expect(
        env.useCases.visits.markVisitedGps(noPlaceEntry.id, {
          locationProvider: provider
        })
      ).rejects.toMatchObject({
        name: "GpsCheckinError",
        code: "PLACE_MISSING_COORDINATES"
      });

      await expect(
        env.useCases.visits.markVisitedGps(noCoordEntry.id, {
          locationProvider: provider
        })
      ).rejects.toMatchObject({
        name: "GpsCheckinError",
        code: "PLACE_MISSING_COORDINATES"
      });

      // Should fail BEFORE invoking geolocation permission prompt
      expect(provider.getCurrentPosition).not.toHaveBeenCalled();
    } finally {
      await env.cleanup();
    }
  });

  it("propagates LocationError (permission denied / timeout) without writing any Visit", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "測試清單",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const place = await env.useCases.places.createPlace({
        name: "臺北大巨蛋",
        latitude: 25.0428,
        longitude: 121.5619,
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        placeId: place.id,
        title: "臺北大巨蛋",
        now: FIXED_NOW
      });

      const deniedProvider = makeFakeProvider(
        new LocationError("PERMISSION_DENIED", "定位權限遭拒絕")
      );
      await expect(
        env.useCases.visits.markVisitedGps(entry.id, {
          locationProvider: deniedProvider
        })
      ).rejects.toMatchObject({
        name: "LocationError",
        code: "PERMISSION_DENIED"
      });

      expect(await env.useCases.visits.listVisitsByEntry(entry.id)).toHaveLength(
        0
      );
    } finally {
      await env.cleanup();
    }
  });

  it("honors different checkinRadiusMeters on two Entries sharing the same Place", async () => {
    const env = await setupUseCasesEnv();
    try {
      const col = await env.useCases.collections.createCollection({
        name: "共用場館測試",
        collectionType: "custom",
        now: FIXED_NOW
      });
      const sharedPlace = await env.useCases.places.createPlace({
        name: "大阪城",
        latitude: 34.6873,
        longitude: 135.5262,
        now: FIXED_NOW
      });
      const parkEntry = await env.useCases.entries.createEntry({
        collectionId: col.id,
        placeId: sharedPlace.id,
        title: "大阪城公園（半徑 450m）",
        checkinRadiusMeters: 450,
        now: FIXED_NOW
      });
      const towerEntry = await env.useCases.entries.createEntry({
        collectionId: col.id,
        placeId: sharedPlace.id,
        title: "大阪城天守閣（半徑 100m）",
        checkinRadiusMeters: 100,
        now: FIXED_NOW
      });

      // ~333m north -> passes 450m entry, rejected by 100m entry
      const provider = makeFakeProvider({
        latitude: 34.6903,
        longitude: 135.5262,
        accuracy: 15
      });

      const ok = await env.useCases.visits.markVisitedGps(parkEntry.id, {
        locationProvider: provider,
        now: FIXED_NOW
      });
      expect(ok.visit.checkinMethod).toBe("gps");
      expect(ok.eligibility.radiusMeters).toBe(450);

      await expect(
        env.useCases.visits.markVisitedGps(towerEntry.id, {
          locationProvider: provider,
          now: FIXED_NOW
        })
      ).rejects.toBeInstanceOf(GpsCheckinError);
    } finally {
      await env.cleanup();
    }
  });

  it("lists only mappable Entries with coordinates (Global & Single Collection) and Visit Timeline sorted newest first", async () => {
    const env = await setupUseCasesEnv();
    try {
      const colA = await env.useCases.collections.createCollection({
        name: "球場清單",
        collectionType: "curated",
        now: FIXED_NOW
      });
      const colB = await env.useCases.collections.createCollection({
        name: "模型清單",
        collectionType: "inventory",
        now: FIXED_NOW
      });

      const tokyoDomePlace = await env.useCases.places.createPlace({
        name: "東京巨蛋",
        latitude: 35.7056,
        longitude: 139.7519,
        now: FIXED_NOW
      });
      const koshienPlace = await env.useCases.places.createPlace({
        name: "甲子園",
        latitude: 34.7213,
        longitude: 135.3616,
        now: FIXED_NOW
      });

      const eDome = await env.useCases.entries.createEntry({
        collectionId: colA.id,
        placeId: tokyoDomePlace.id,
        title: "東京巨蛋",
        status: "collected",
        now: FIXED_NOW
      });
      await env.useCases.entries.createEntry({
        collectionId: colA.id,
        placeId: koshienPlace.id,
        title: "甲子園",
        status: "planned",
        now: FIXED_NOW
      });
      // Entry without Place -> MUST NOT appear on map
      const eModel = await env.useCases.entries.createEntry({
        collectionId: colB.id,
        title: "公仔 A（無座標）",
        status: "collected",
        now: FIXED_NOW
      });

      // Record 1 manual visit (earlier) and 1 GPS visit (later)
      const manualVisit = await env.useCases.visits.markVisitedManual(
        eModel.id,
        {
          visitedAt: "2026-08-01T10:00:00.000Z",
          now: FIXED_NOW
        }
      );
      const gpsVisit = await env.useCases.visits.markVisitedGps(eDome.id, {
        locationProvider: makeFakeProvider({
          latitude: 35.7056,
          longitude: 139.7519,
          accuracy: 8
        }),
        visitedAt: "2026-10-01T10:00:00.000Z",
        now: FIXED_NOW
      });

      // Global mappable entries: only 2 (東京巨蛋, 甲子園); 公仔 A excluded!
      const globalMap = await env.useCases.entries.listMappableEntries();
      expect(globalMap).toHaveLength(2);
      expect(globalMap.map((i) => i.entry.title).sort()).toEqual([
        "東京巨蛋",
        "甲子園"
      ]);

      // Filter mappable entries by isVisited=true -> only 東京巨蛋
      const visitedMap = await env.useCases.entries.listMappableEntries({
        collectionId: colA.id,
        isVisited: true
      });
      expect(visitedMap).toHaveLength(1);
      expect(visitedMap[0]?.entry.id).toBe(eDome.id);
      expect(visitedMap[0]?.display.badges).toEqual(["collected", "visited"]);

      // Timeline lists newest first (GPS visit Oct -> Manual visit Aug)
      const timeline = await env.useCases.visits.listVisitTimeline();
      expect(timeline).toHaveLength(2);
      expect(timeline[0]?.visit.id).toBe(gpsVisit.visit.id);
      expect(timeline[0]?.visit.checkinMethod).toBe("gps");
      expect(timeline[0]?.place?.name).toBe("東京巨蛋");
      expect(timeline[1]?.visit.id).toBe(manualVisit.visit.id);
      expect(timeline[1]?.visit.checkinMethod).toBe("manual");
      expect(timeline[1]?.place).toBeUndefined();

      // Deleting GPS visit updates timeline & map isVisited while keeping collected intact
      await env.useCases.visits.deleteVisit(gpsVisit.visit.id);
      const timelineAfter = await env.useCases.visits.listVisitTimeline();
      expect(timelineAfter).toHaveLength(1);
      const mapAfter = await env.useCases.entries.listMappableEntries({
        collectionId: colA.id,
        isVisited: true
      });
      expect(mapAfter).toHaveLength(0);
      expect((await env.repos.entries.getById(eDome.id))?.status).toBe(
        "collected"
      );
    } finally {
      await env.cleanup();
    }
  });
});
