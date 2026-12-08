import { describe, expect, it } from "vitest";
import { isUuidV7 } from "@collection-mania/core";
import { FIXED_NOW, setupUseCasesEnv } from "./helpers.js";

const UPDATED_NOW = "2026-11-27T01:00:00.000Z";
const SECOND_UPDATED_NOW = "2026-11-27T02:00:00.000Z";
const DELETED_AT = "2026-11-27T03:00:00.000Z";
const SECOND_DELETED_AT = "2026-11-27T04:00:00.000Z";
const MISSING_PLACE_ID = "01900000-0000-7000-8000-000000000000";

describe("PlaceUseCases", () => {
  it("creates a place with full fields, retrieves it via getPlace, and lists multiple places via listPlaces", async () => {
    const env = await setupUseCasesEnv();
    try {
      const tokyoDome = await env.useCases.places.createPlace({
        name: "東京巨蛋",
        countryCode: "JP",
        latitude: 35.7056,
        longitude: 139.7519,
        address: "東京都文京区後楽1-3-61",
        timezone: "Asia/Tokyo",
        now: FIXED_NOW
      });

      expect(isUuidV7(tokyoDome.id)).toBe(true);
      expect(tokyoDome).toEqual({
        id: tokyoDome.id,
        name: "東京巨蛋",
        countryCode: "JP",
        latitude: 35.7056,
        longitude: 139.7519,
        address: "東京都文京区後楽1-3-61",
        timezone: "Asia/Tokyo",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });
      expect(tokyoDome.deletedAt).toBeUndefined();

      const fetched = await env.useCases.places.getPlace(tokyoDome.id);
      expect(fetched).toEqual(tokyoDome);

      const taipeiDome = await env.useCases.places.createPlace({
        name: "臺北大巨蛋",
        countryCode: "TW",
        latitude: 25.0422,
        longitude: 121.5601,
        address: "台北市信義區忠孝東路四段515號",
        timezone: "Asia/Taipei",
        now: FIXED_NOW
      });

      const places = await env.useCases.places.listPlaces();
      expect(places).toHaveLength(2);
      expect(places).toEqual(expect.arrayContaining([tokyoDome, taipeiDome]));
    } finally {
      await env.cleanup();
    }
  });

  it("creates a place with only name and omits optional coordinate and metadata fields", async () => {
    const env = await setupUseCasesEnv();
    try {
      const place = await env.useCases.places.createPlace({
        name: "未定座標地點",
        now: FIXED_NOW
      });

      expect(isUuidV7(place.id)).toBe(true);
      expect(place).toEqual({
        id: place.id,
        name: "未定座標地點",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      });
      expect(place.countryCode).toBeUndefined();
      expect(place.latitude).toBeUndefined();
      expect(place.longitude).toBeUndefined();
      expect(place.address).toBeUndefined();
      expect(place.timezone).toBeUndefined();
      expect("latitude" in place).toBe(false);
      expect("longitude" in place).toBe(false);

      const fetched = await env.useCases.places.getPlace(place.id);
      expect(fetched).toEqual(place);
      expect(fetched?.latitude).toBeUndefined();
      expect(fetched?.longitude).toBeUndefined();
    } finally {
      await env.cleanup();
    }
  });

  it("updates only name while preserving other fields and sets updatedAt from injected now without changing createdAt", async () => {
    const env = await setupUseCasesEnv();
    try {
      const created = await env.useCases.places.createPlace({
        name: "東京巨蛋",
        countryCode: "JP",
        latitude: 35.7056,
        longitude: 139.7519,
        address: "東京都文京区後楽1-3-61",
        timezone: "Asia/Tokyo",
        now: FIXED_NOW
      });

      const updated = await env.useCases.places.updatePlace(created.id, {
        name: "東京ドーム",
        now: UPDATED_NOW
      });

      expect(updated).toEqual({
        id: created.id,
        name: "東京ドーム",
        countryCode: "JP",
        latitude: 35.7056,
        longitude: 139.7519,
        address: "東京都文京区後楽1-3-61",
        timezone: "Asia/Tokyo",
        createdAt: FIXED_NOW,
        updatedAt: UPDATED_NOW
      });

      const fetched = await env.useCases.places.getPlace(created.id);
      expect(fetched).toEqual(updated);
    } finally {
      await env.cleanup();
    }
  });

  it("clears nullable optional fields when patch passes null without affecting other fields", async () => {
    const env = await setupUseCasesEnv();
    try {
      const created = await env.useCases.places.createPlace({
        name: "甲子園球場",
        countryCode: "JP",
        latitude: 34.7212,
        longitude: 135.3616,
        address: "兵庫県西宮市甲子園町1-82",
        timezone: "Asia/Tokyo",
        now: FIXED_NOW
      });

      const clearedAddressAndTimezone = await env.useCases.places.updatePlace(
        created.id,
        {
          address: null,
          timezone: null,
          now: UPDATED_NOW
        }
      );

      expect(clearedAddressAndTimezone.name).toBe("甲子園球場");
      expect(clearedAddressAndTimezone.countryCode).toBe("JP");
      expect(clearedAddressAndTimezone.latitude).toBe(34.7212);
      expect(clearedAddressAndTimezone.longitude).toBe(135.3616);
      expect(clearedAddressAndTimezone.address).toBeUndefined();
      expect(clearedAddressAndTimezone.timezone).toBeUndefined();
      expect(clearedAddressAndTimezone.createdAt).toBe(FIXED_NOW);
      expect(clearedAddressAndTimezone.updatedAt).toBe(UPDATED_NOW);

      const fetchedAfterFirstClear = await env.useCases.places.getPlace(
        created.id
      );
      expect(fetchedAfterFirstClear?.address).toBeUndefined();
      expect(fetchedAfterFirstClear?.timezone).toBeUndefined();
      expect(fetchedAfterFirstClear?.countryCode).toBe("JP");

      const clearedGeoAndCountry = await env.useCases.places.updatePlace(
        created.id,
        {
          countryCode: null,
          latitude: null,
          longitude: null,
          now: SECOND_UPDATED_NOW
        }
      );

      expect(clearedGeoAndCountry.name).toBe("甲子園球場");
      expect(clearedGeoAndCountry.countryCode).toBeUndefined();
      expect(clearedGeoAndCountry.latitude).toBeUndefined();
      expect(clearedGeoAndCountry.longitude).toBeUndefined();
      expect(clearedGeoAndCountry.createdAt).toBe(FIXED_NOW);
      expect(clearedGeoAndCountry.updatedAt).toBe(SECOND_UPDATED_NOW);
    } finally {
      await env.cleanup();
    }
  });

  it("shares one place across multiple entries and reflects place updates in entry details", async () => {
    const env = await setupUseCasesEnv();
    try {
      const collection = await env.useCases.collections.createCollection({
        name: "共用地點清單",
        collectionType: "custom",
        now: FIXED_NOW
      });

      const sharedPlace = await env.useCases.places.createPlace({
        name: "大阪城公園",
        countryCode: "JP",
        latitude: 34.6873,
        longitude: 135.5262,
        address: "大阪府大阪市中央区大阪城",
        timezone: "Asia/Tokyo",
        now: FIXED_NOW
      });

      const entry1 = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        placeId: sharedPlace.id,
        title: "大阪城天守閣",
        now: FIXED_NOW
      });
      const entry2 = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        placeId: sharedPlace.id,
        title: "大阪城西之丸庭園",
        now: FIXED_NOW
      });

      const updatedPlace = await env.useCases.places.updatePlace(
        sharedPlace.id,
        {
          name: "大阪城公園（已更新）",
          address: "大阪府大阪市中央区大阪城1-1",
          now: UPDATED_NOW
        }
      );

      const detail1 = await env.useCases.entries.getEntryDetail(entry1.id);
      const detail2 = await env.useCases.entries.getEntryDetail(entry2.id);

      expect(detail1?.place).toEqual(updatedPlace);
      expect(detail2?.place).toEqual(updatedPlace);
    } finally {
      await env.cleanup();
    }
  });

  it("throws Place not found when updating a non-existent place and returns undefined from getPlace", async () => {
    const env = await setupUseCasesEnv();
    try {
      expect(await env.useCases.places.getPlace(MISSING_PLACE_ID)).toBeUndefined();

      await expect(
        env.useCases.places.updatePlace(MISSING_PLACE_ID, {
          name: "不存在的地點",
          now: UPDATED_NOW
        })
      ).rejects.toThrow(`Place not found: ${MISSING_PLACE_ID}`);
    } finally {
      await env.cleanup();
    }
  });

  it("soft-deletes a place so getPlace and listPlaces exclude it while retaining the tombstone record", async () => {
    const env = await setupUseCasesEnv();
    try {
      const target = await env.useCases.places.createPlace({
        name: "待刪除地點",
        countryCode: "JP",
        latitude: 35.6812,
        longitude: 139.7671,
        now: FIXED_NOW
      });
      const active = await env.useCases.places.createPlace({
        name: "保留地點",
        countryCode: "TW",
        latitude: 25.0478,
        longitude: 121.517,
        now: FIXED_NOW
      });

      const deleted = await env.useCases.places.deletePlace(
        target.id,
        DELETED_AT
      );
      expect(deleted).toBe(true);

      expect(await env.useCases.places.getPlace(target.id)).toBeUndefined();
      expect(await env.useCases.places.listPlaces()).toEqual([active]);

      const tombstone = await env.repos.places.getById(target.id, {
        includeDeleted: true
      });
      expect(tombstone).toBeDefined();
      expect(tombstone?.deletedAt).toBe(DELETED_AT);
      expect(tombstone?.updatedAt).toBe(DELETED_AT);
      expect(tombstone?.createdAt).toBe(FIXED_NOW);

      expect(
        await env.useCases.places.deletePlace(target.id, SECOND_DELETED_AT)
      ).toBe(false);

      await expect(
        env.useCases.places.updatePlace(target.id, {
          name: "嘗試更新已軟刪地點",
          now: SECOND_DELETED_AT
        })
      ).rejects.toThrow(`Place not found: ${target.id}`);
    } finally {
      await env.cleanup();
    }
  });

  it("refuses to delete a place still used by an active entry and allows it once the entry is deleted", async () => {
    const env = await setupUseCasesEnv();
    try {
      const place = await env.useCases.places.createPlace({
        name: "阪神甲子園球場",
        countryCode: "JP",
        latitude: 34.7213,
        longitude: 135.3616,
        now: FIXED_NOW
      });
      const collection = await env.useCases.collections.createCollection({
        name: "日本職棒球場",
        collectionType: "curated",
        visibility: "private",
        now: FIXED_NOW
      });
      const other = await env.useCases.collections.createCollection({
        name: "高校野球聖地",
        collectionType: "custom",
        visibility: "private",
        now: FIXED_NOW
      });
      const entry = await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "甲子園（職棒）",
        placeId: place.id,
        now: FIXED_NOW
      });
      const shared = await env.useCases.entries.createEntry({
        collectionId: other.id,
        title: "甲子園（高校野球）",
        placeId: place.id,
        now: FIXED_NOW
      });

      await expect(
        env.useCases.places.deletePlace(place.id, DELETED_AT)
      ).rejects.toThrow(`Place is still used by 2 active entries: ${place.id}`);
      expect(await env.useCases.places.getPlace(place.id)).toEqual(place);

      await env.useCases.entries.deleteEntry(entry.id, {
        deletedAt: DELETED_AT
      });
      await expect(
        env.useCases.places.deletePlace(place.id, DELETED_AT)
      ).rejects.toThrow(`Place is still used by 1 active entry: ${place.id}`);
      expect(await env.useCases.places.getPlace(place.id)).toEqual(place);

      await env.useCases.entries.deleteEntry(shared.id, {
        deletedAt: SECOND_DELETED_AT
      });
      expect(
        await env.useCases.places.deletePlace(place.id, SECOND_DELETED_AT)
      ).toBe(true);
      expect(await env.useCases.places.getPlace(place.id)).toBeUndefined();
    } finally {
      await env.cleanup();
    }
  });

  it("returns false for an already deleted place even if an active entry still references it", async () => {
    const env = await setupUseCasesEnv();
    try {
      const place = await env.useCases.places.createPlace({
        name: "舊資料地點",
        now: FIXED_NOW
      });
      const collection = await env.useCases.collections.createCollection({
        name: "舊資料清單",
        collectionType: "custom",
        visibility: "private",
        now: FIXED_NOW
      });
      await env.useCases.entries.createEntry({
        collectionId: collection.id,
        title: "指向已刪地點的項目",
        placeId: place.id,
        now: FIXED_NOW
      });
      // Simulate legacy data written before the in-use guard existed
      expect(await env.repos.places.softDelete(place.id, DELETED_AT)).toBe(true);

      expect(
        await env.useCases.places.deletePlace(place.id, SECOND_DELETED_AT)
      ).toBe(false);
      const tombstone = await env.repos.places.getById(place.id, {
        includeDeleted: true
      });
      expect(tombstone?.deletedAt).toBe(DELETED_AT);
    } finally {
      await env.cleanup();
    }
  });

  it("returns false when deleting a non-existent place", async () => {
    const env = await setupUseCasesEnv();
    try {
      const deleted = await env.useCases.places.deletePlace(
        MISSING_PLACE_ID,
        DELETED_AT
      );
      expect(deleted).toBe(false);
    } finally {
      await env.cleanup();
    }
  });

  it("rejects invalid place fields on createPlace and updatePlace via schema validation", async () => {
    const expectRejectionMessages = async (
      promise: Promise<unknown>,
      patterns: readonly RegExp[]
    ): Promise<void> => {
      let caught: unknown;
      try {
        await promise;
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      if (!(caught instanceof Error)) {
        return;
      }
      for (const pattern of patterns) {
        expect(caught.message).toMatch(pattern);
      }
    };

    const env = await setupUseCasesEnv();
    try {
      await expectRejectionMessages(
        env.useCases.places.createPlace({
          name: "",
          now: FIXED_NOW
        }),
        [/name/, /at least 1 character/]
      );

      await expectRejectionMessages(
        env.useCases.places.createPlace({
          name: "無效緯度地點",
          latitude: 95,
          longitude: 139.75,
          now: FIXED_NOW
        }),
        [/latitude/, /less than or equal to 90/]
      );

      const valid = await env.useCases.places.createPlace({
        name: "合法地點",
        latitude: 35.0,
        longitude: 135.0,
        now: FIXED_NOW
      });

      await expectRejectionMessages(
        env.useCases.places.updatePlace(valid.id, {
          longitude: -181,
          now: UPDATED_NOW
        }),
        [/longitude/, /greater than or equal to -180/]
      );

      const afterFailedUpdate = await env.useCases.places.getPlace(valid.id);
      expect(afterFailedUpdate).toEqual(valid);
    } finally {
      await env.cleanup();
    }
  });
});
