import { describe, expect, it } from "vitest";
import { createId, type Translation } from "@collection-mania/core";
import {
  createTranslator,
  resolveTranslatedField,
  t
} from "../src/index.js";

const FIXED_NOW = "2026-11-27T00:00:00.000Z";

describe("@collection-mania/i18n (Spec v1.2 §6.4)", () => {
  it("resolves Traditional Chinese messages and supports parameter interpolation", () => {
    expect(t("zh-Hant", "status.collected")).toBe("已收藏");
    expect(t("zh-Hant", "badge.visitedCount", { count: 3 })).toBe(
      "已造訪（3 次）"
    );
    expect(
      t("zh-Hant", "home.progressDetail", { completed: 2, eligible: 5 })
    ).toBe("已完成 2 / 5 項");
    expect(t("zh-Hant", "common.offlineReady")).toBe(
      "完全離線可用（本機 Dexie）"
    );
    expect(t("zh-Hant", "common.offlineReadySqlite")).toBe(
      "完全離線可用（原生 SQLite）"
    );
  });

  it("supports ja and en overrides while falling back to zh-Hant for untranslated keys", () => {
    const jaT = createTranslator("ja");
    const enT = createTranslator("en");

    // Translated keys use target locale
    expect(jaT("status.collected")).toBe("コレクション済み");
    expect(enT("status.collected")).toBe("Collected");
    expect(enT("badge.visitedCount", { count: 2 })).toBe("Visited (2x)");

    // Untranslated Phase 1 keys fall back cleanly to zh-Hant
    expect(jaT("backup.overwriteWarning")).toBe(
      t("zh-Hant", "backup.overwriteWarning")
    );
    expect(enT("detail.photoOnlyError")).toBe(
      t("zh-Hant", "detail.photoOnlyError")
    );
  });

  it("resolves data translations from translations rows without cramming languages into one field", () => {
    const ownerId = createId();
    const rows: Translation[] = [
      {
        id: createId(),
        ownerType: "entry",
        ownerId,
        field: "title",
        locale: "en",
        text: "Matsue Castle",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      },
      {
        id: createId(),
        ownerType: "entry",
        ownerId,
        field: "title",
        locale: "zh-Hant",
        text: "松江城（繁中）",
        deletedAt: FIXED_NOW, // soft-deleted translation must be ignored
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW
      }
    ];

    expect(resolveTranslatedField("松江城", rows, "title", "en")).toBe(
      "Matsue Castle"
    );
    expect(resolveTranslatedField("松江城", rows, "title", "ja")).toBe("松江城");
    expect(resolveTranslatedField("松江城", rows, "title", "zh-Hant")).toBe(
      "松江城"
    );
  });
});
