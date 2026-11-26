import { describe, expect, it } from "vitest";
import {
  APP_SETTINGS_ID,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  SCHEMA_VERSION,
  appSettingsSchema,
  backupManifestSchema,
  catalogTemplateEntrySchema,
  catalogTemplateSchema,
  collectionEntrySchema,
  collectionSchema,
  completionKeySchema,
  createId,
  entryStatusSchema,
  mediaSchema,
  phase1MediaKindSchema,
  placeSchema,
  storageKeySchema,
  visitSchema
} from "../src/index.js";
import { FIXED_NOW } from "./helpers.js";

describe("Domain Zod schemas (Spec v1.2)", () => {
  it("accepts only the four persisted EntryStatus values and strictly rejects 'visited'", () => {
    for (const status of [
      "not_visited",
      "planned",
      "collected",
      "excluded"
    ] as const) {
      expect(entryStatusSchema.safeParse(status).success).toBe(true);
    }

    expect(entryStatusSchema.safeParse("visited").success).toBe(false);
  });

  it("rejects CollectionEntry with status='visited'", () => {
    const result = collectionEntrySchema.safeParse({
      id: createId(),
      collectionId: createId(),
      title: "東京巨蛋",
      status: "visited",
      sortOrder: 0,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });

    expect(result.success).toBe(false);
  });

  it("allows 'visited' as a derived CompletionKey on Collection", () => {
    expect(completionKeySchema.safeParse("visited").success).toBe(true);

    const parsed = collectionSchema.parse({
      id: createId(),
      name: "日本職棒球場",
      collectionType: "curated",
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });

    expect(parsed.completionStatuses).toEqual(["visited", "collected"]);
    expect(parsed.visibility).toBe("private");
  });

  it("forbids checkinRadiusMeters on Place (radius belongs on CollectionEntry)", () => {
    const validPlace = placeSchema.safeParse({
      id: createId(),
      name: "東京巨蛋",
      countryCode: "JP",
      latitude: 35.7056,
      longitude: 139.7519,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    expect(validPlace.success).toBe(true);

    const placeWithRadius = placeSchema.safeParse({
      id: createId(),
      name: "東京巨蛋",
      checkinRadiusMeters: 300,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    expect(placeWithRadius.success).toBe(false);

    const entryWithRadius = collectionEntrySchema.safeParse({
      id: createId(),
      collectionId: createId(),
      placeId: createId(),
      title: "東京巨蛋",
      status: "not_visited",
      checkinRadiusMeters: 300,
      templateId: "npb-stadiums",
      templateEntryId: "tokyo-dome",
      templateVersion: "1.0.0",
      isUserModified: false,
      userModifiedFields: [],
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    expect(entryWithRadius.success).toBe(true);
  });

  it("enforces relative storageKey and rejects device absolute paths", () => {
    const mediaId = createId();
    expect(storageKeySchema.safeParse(`${mediaId}.jpg`).success).toBe(true);
    expect(storageKeySchema.safeParse(`photos/${mediaId}.jpg`).success).toBe(
      true
    );

    const forbiddenPaths = [
      "",
      "/var/mobile/Containers/Data/photo.jpg",
      "C:\\Users\\ChengYen\\Pictures\\photo.jpg",
      "D:/photos/photo.jpg",
      "file:///var/mobile/photo.jpg",
      "../escape.jpg",
      "photos/../escape.jpg",
      "photos\\photo.jpg"
    ];

    for (const badPath of forbiddenPaths) {
      expect(storageKeySchema.safeParse(badPath).success).toBe(false);
    }

    const validMedia = mediaSchema.safeParse({
      id: mediaId,
      kind: "photo",
      mimeType: "image/jpeg",
      storageKey: `${mediaId}.jpg`,
      sizeBytes: 123456,
      sha256: "a".repeat(64),
      width: 1600,
      height: 1200,
      exifStripped: true,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    expect(validMedia.success).toBe(true);

    expect(phase1MediaKindSchema.safeParse("photo").success).toBe(true);
    expect(phase1MediaKindSchema.safeParse("video").success).toBe(false);
  });

  it("validates Visit checkinMethod and rating bounds", () => {
    const entryId = createId();
    expect(
      visitSchema.safeParse({
        id: createId(),
        entryId,
        visitedAt: FIXED_NOW,
        checkinMethod: "manual",
        rating: 5,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      }).success
    ).toBe(true);

    expect(
      visitSchema.safeParse({
        id: createId(),
        entryId,
        visitedAt: FIXED_NOW,
        checkinMethod: "manual",
        rating: 6,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      }).success
    ).toBe(false);

    expect(
      visitSchema.safeParse({
        id: createId(),
        entryId,
        visitedAt: FIXED_NOW,
        checkinMethod: "manual",
        rating: 3.5,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      }).success
    ).toBe(false);
  });

  it("validates singleton AppSettings defaults", () => {
    const settings = appSettingsSchema.parse({
      id: APP_SETTINGS_ID,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });

    expect(settings.schemaVersion).toBe(SCHEMA_VERSION);
    expect(settings.defaultCheckinRadiusMeters).toBe(200);
    expect(settings.defaultAccuracyMeters).toBe(50);
    expect(settings.uiLocale).toBe("zh-Hant");

    expect(
      appSettingsSchema.safeParse({
        id: createId(),
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      }).success
    ).toBe(false);
  });

  it("requires provenance and license fields on CatalogTemplate", () => {
    const validTemplate = catalogTemplateSchema.safeParse({
      id: "npb-stadiums@0.1.0",
      templateId: "npb-stadiums",
      templateVersion: "0.1.0",
      title: "日本職棒球場（開發樣本）",
      sourceName: "Internal Prototype",
      license: "UNVERIFIED-DEV-ONLY",
      attribution: "Dev sample only; not cleared for distribution",
      retrievedAt: FIXED_NOW,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    expect(validTemplate.success).toBe(true);

    const missingLicense = catalogTemplateSchema.safeParse({
      id: "npb-stadiums@0.1.0",
      templateId: "npb-stadiums",
      templateVersion: "0.1.0",
      title: "日本職棒球場",
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    expect(missingLicense.success).toBe(false);

    const validTemplateEntry = catalogTemplateEntrySchema.safeParse({
      id: "npb-stadiums@0.1.0#tokyo-dome",
      templateId: "npb-stadiums",
      templateVersion: "0.1.0",
      templateEntryId: "tokyo-dome",
      title: "東京ドーム",
      suggestedCheckinRadiusMeters: 250,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    expect(validTemplateEntry.success).toBe(true);
  });

  it("validates .collectbox backup manifest structure", () => {
    const parsed = backupManifestSchema.safeParse({
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      appVersion: "0.1.0",
      createdAt: FIXED_NOW,
      deviceId: createId(),
      includesOriginals: true,
      includesThumbnails: false,
      includesDeleted: true,
      counts: {
        collections: 1,
        entries: 2,
        places: 1,
        visits: 3,
        media: 1
      }
    });
    expect(parsed.success).toBe(true);
  });
});
