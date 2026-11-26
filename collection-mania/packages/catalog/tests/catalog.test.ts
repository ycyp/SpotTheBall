import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createId } from "@collection-mania/core";
import { createDexieRepositories } from "@collection-mania/database";
import {
  BASEBALL_STADIUMS_DEV_SAMPLE,
  applyCatalogTemplateUpdate,
  catalogFileSchema,
  importCatalogTemplate
} from "../src/index.js";

const FIXED_NOW = "2026-11-27T00:00:00.000Z";

async function createTestRepos() {
  const repos = createDexieRepositories({
    databaseName: `collectbox-${createId()}`,
    indexedDB: new IDBFactory(),
    IDBKeyRange
  });
  await repos.initialize();
  return repos;
}

describe("@collection-mania/catalog (Spec v1.2 §7 & §14)", () => {
  it("validates static data/catalogs JSON and matches bundled dev sample", () => {
    const jsonPath = fileURLToPath(
      new URL(
        "../../../data/catalogs/baseball-stadiums-dev/0.1.0/catalog.json",
        import.meta.url
      )
    );
    const parsed = catalogFileSchema.parse(
      JSON.parse(readFileSync(jsonPath, "utf-8"))
    );

    expect(parsed).toEqual(BASEBALL_STADIUMS_DEV_SAMPLE);
    expect(parsed.isLicenseCleared).toBe(false);
    expect(parsed.license).toBe("UNVERIFIED-DEV-ONLY");
  });

  it("imports dev sample into user Collection with provenance, Entry radius, and separate translations", async () => {
    const repos = await createTestRepos();
    try {
      const result = await importCatalogTemplate(
        repos,
        BASEBALL_STADIUMS_DEV_SAMPLE,
        { now: FIXED_NOW }
      );

      expect(result.isLicenseCleared).toBe(false);
      expect(result.collection.visibility).toBe("private");
      expect(result.collection.templateId).toBe("baseball-stadiums-dev");
      expect(result.collection.templateVersion).toBe("0.1.0");
      expect(result.entriesCount).toBe(
        BASEBALL_STADIUMS_DEV_SAMPLE.entries.length
      );
      expect(result.placesCount).toBe(
        BASEBALL_STADIUMS_DEV_SAMPLE.entries.length
      );

      const storedTemplate = await repos.catalogTemplates.getByTemplateVersion(
        "baseball-stadiums-dev",
        "0.1.0"
      );
      expect(storedTemplate?.sourceName).toContain("SpotTheBall");
      expect(storedTemplate?.license).toBe("UNVERIFIED-DEV-ONLY");

      const entries = await repos.entries.listByCollection(
        result.collection.id
      );
      const tokyoDome = entries.find(
        (e) => e.templateEntryId === "npb-tokyo-dome"
      );
      expect(tokyoDome).toBeDefined();
      expect(tokyoDome?.status).toBe("not_visited");
      expect(tokyoDome?.checkinRadiusMeters).toBe(300);
      expect(tokyoDome?.isUserModified).toBe(false);

      // Translations stored in separate table (not crammed into title)
      const translations = await repos.translations.listByOwner(
        "entry",
        tokyoDome!.id
      );
      expect(translations.map((tr) => `${tr.locale}:${tr.text}`).sort()).toEqual([
        "en:Tokyo Dome",
        "ja:東京ドーム"
      ]);
    } finally {
      await repos.close();
    }
  });

  it("never silently overwrites userModifiedFields or auto-deletes removed template items on update", async () => {
    const repos = await createTestRepos();
    try {
      const imported = await importCatalogTemplate(
        repos,
        BASEBALL_STADIUMS_DEV_SAMPLE,
        { now: FIXED_NOW }
      );
      const entries = await repos.entries.listByCollection(
        imported.collection.id
      );
      const tokyoDome = entries.find(
        (e) => e.templateEntryId === "npb-tokyo-dome"
      )!;
      const taipeiDome = entries.find(
        (e) => e.templateEntryId === "cpbl-taipei-dome"
      )!;

      // User customizes Tokyo Dome title
      await repos.entries.update({
        ...tokyoDome,
        title: "我的東京巨蛋回憶",
        isUserModified: true,
        userModifiedFields: ["title"],
        userModifiedAt: "2026-11-27T01:00:00.000Z",
        updatedAt: "2026-11-27T01:00:00.000Z"
      });

      // Template v0.2.0 updates Tokyo Dome title & description, removes Taipei Dome, adds a new stadium
      const v2Catalog = {
        ...BASEBALL_STADIUMS_DEV_SAMPLE,
        templateVersion: "0.2.0",
        entries: [
          {
            templateEntryId: "npb-tokyo-dome",
            title: "東京巨蛋（新版官方名稱）",
            description: "NPB・東京・讀賣巨人（新版描述）",
            countryCode: "JP",
            latitude: 35.7056,
            longitude: 139.7519,
            suggestedCheckinRadiusMeters: 350
          },
          {
            templateEntryId: "cpbl-tainan-apac",
            title: "亞太國際棒球訓練中心",
            countryCode: "TW",
            latitude: 23.0628,
            longitude: 120.2364,
            suggestedCheckinRadiusMeters: 250
          }
        ]
      };

      const updateRes = await applyCatalogTemplateUpdate(
        repos,
        imported.collection.id,
        v2Catalog,
        "2026-11-27T02:00:00.000Z"
      );

      // User-modified title MUST NOT be overwritten, while unmodified description & radius update cleanly
      const updatedTokyo = await repos.entries.getById(tokyoDome.id);
      expect(updatedTokyo?.title).toBe("我的東京巨蛋回憶");
      expect(updatedTokyo?.description).toBe("NPB・東京・讀賣巨人（新版描述）");
      expect(updatedTokyo?.checkinRadiusMeters).toBe(350);

      // Removed template item MUST NOT be auto-deleted
      const stillAliveTaipei = await repos.entries.getById(taipeiDome.id);
      expect(stillAliveTaipei).toBeDefined();
      expect(updateRes.removedFromTemplateEntryIds).toContain(taipeiDome.id);

      // New item reported for user opt-in
      expect(
        updateRes.newTemplateEntries.map((e) => e.templateEntryId)
      ).toEqual(["cpbl-tainan-apac"]);
    } finally {
      await repos.close();
    }
  });
});
