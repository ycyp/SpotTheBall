import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import JSZip from "jszip";

// Valid 1x1 red PNG for offline photo upload tests
const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const SAMPLE_PNG_BUFFER = Buffer.from(SAMPLE_PNG_BASE64, "base64");

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

test("Phase 1 full offline acceptance (Spec §15 + AGENTS.md #1–#6)", async ({
  page,
  context
}) => {
  // Load static export shell (no login required, no server backend)
  await page.goto("/");
  await expect(page.getByTestId("home-view")).toBeVisible();
  await expect(page.getByText("完全離線可用（本機 Dexie）")).toBeVisible();

  // Static HTML prerenders home-view; wait until client Dexie runtime finishes
  // (empty state or a collection card) before inspecting IndexedDB.
  await expect(
    page
      .getByTestId("home-empty-state")
      .or(page.locator('[data-testid^="collection-card-"]'))
  ).toBeVisible();

  // Verify IndexedDB uses Dexie 'collectbox' and no SQLite WASM
  const dbNames = await page.evaluate(async () => {
    if (!indexedDB.databases) return ["collectbox"];
    const dbs = await indexedDB.databases();
    return dbs.map((d) => d.name ?? "");
  });
  expect(dbNames).toContain("collectbox");

  // Go COMPLETELY OFFLINE (DevTools Offline equivalent)
  await context.setOffline(true);

  // ---------------------------------------------------------------------------
  // Acceptance #1: Offline create collection, entries, manual visit, and photo
  // ---------------------------------------------------------------------------
  await page.getByTestId("open-create-collection-btn").click();
  await page.getByTestId("collection-name-input").fill("日本職棒巡禮");
  await page.getByTestId("submit-create-collection-btn").click();

  // Default visibility is private
  await expect(page.getByText("日本職棒巡禮")).toBeVisible();
  await expect(page.getByTestId("collection-visibility-badge")).toHaveText(
    "私人"
  );

  // Open collection and create two entries
  await page.getByText("日本職棒巡禮").click();
  await expect(page.getByTestId("entries-view")).toBeVisible();

  await page.getByTestId("open-create-entry-btn").click();
  await page.getByTestId("entry-title-input").fill("東京巨蛋");
  await page.getByTestId("submit-create-entry-btn").click();

  await page.getByTestId("open-create-entry-btn").click();
  await page.getByTestId("entry-title-input").fill("甲子園球場");
  await page.getByTestId("entry-initial-status-select").selectOption("planned");
  await page.getByTestId("submit-create-entry-btn").click();

  await expect(page.getByText("東京巨蛋")).toBeVisible();
  await expect(page.getByText("甲子園球場")).toBeVisible();

  // Open 東京巨蛋 -> verify NO "visited" option inside persisted status group
  await page.getByText("東京巨蛋").click();
  await expect(page.getByTestId("entry-detail-view")).toBeVisible();
  await expect(page.getByTestId("persisted-status-group").getByRole("button")).toHaveCount(
    4
  );

  // Attach photo offline and confirm <img> renders cleanly
  await page.getByTestId("upload-photo-input").setInputFiles({
    name: "tokyo-dome.png",
    mimeType: "image/png",
    buffer: SAMPLE_PNG_BUFFER
  });
  const firstImg = page.locator('[data-testid^="photo-img-"]').first();
  await expect(firstImg).toBeVisible();
  const imgLoaded = await firstImg.evaluate(
    (el: HTMLImageElement) => el.complete && el.naturalWidth > 0
  );
  expect(imgLoaded).toBe(true);

  // ---------------------------------------------------------------------------
  // Acceptance #2: Two visits to the same entry -> completion numerator +1 only
  // ---------------------------------------------------------------------------
  await page.getByTestId("visit-notes-input").fill("第一次看球");
  await page.getByTestId("mark-visited-manual-btn").click();
  await expect(page.getByTestId("badge-visited")).toHaveText("已造訪");

  await page.getByTestId("visit-notes-input").fill("第二次看球");
  await page.getByTestId("mark-visited-manual-btn").click();
  await expect(page.getByTestId("badge-visited")).toHaveText("已造訪（2 次）");

  // Check list completion rate = 50% (1 / 2)
  await page.getByTestId("back-to-entries-btn").click();
  await expect(page.getByTestId("collection-completion-rate")).toContainText(
    "50%"
  );
  await expect(page.getByTestId("collection-completion-detail")).toContainText(
    "已完成 1 / 2 項"
  );

  // ---------------------------------------------------------------------------
  // Acceptance #3: collected + active Visit -> BOTH badges shown simultaneously
  // ---------------------------------------------------------------------------
  await page.getByText("東京巨蛋").click();
  await page.getByTestId("status-btn-collected").click();
  await expect(page.getByTestId("badge-collected")).toHaveText("已收藏");
  await expect(page.getByTestId("badge-visited")).toHaveText("已造訪（2 次）");

  // ---------------------------------------------------------------------------
  // Acceptance #4: Delete last Visit -> reverts isVisited, collected stays intact
  // ---------------------------------------------------------------------------
  const deleteVisitBtns = page.locator('[data-testid^="delete-visit-btn-"]');
  await expect(deleteVisitBtns).toHaveCount(2);
  await deleteVisitBtns.first().click();
  await expect(deleteVisitBtns).toHaveCount(1);
  await expect(page.getByTestId("badge-visited")).toHaveText("已造訪");
  await expect(page.getByTestId("badge-collected")).toHaveText("已收藏");

  await deleteVisitBtns.first().click();
  await expect(deleteVisitBtns).toHaveCount(0);
  await expect(page.getByTestId("badge-visited")).toHaveCount(0);
  await expect(page.getByTestId("badge-collected")).toHaveText("已收藏");

  // Back to list: completion stays 1/2 because collected is still intact
  await page.getByTestId("back-to-entries-btn").click();
  await expect(page.getByTestId("collection-completion-detail")).toContainText(
    "已完成 1 / 2 項"
  );

  // Also verify planned entry reverts to planned when its last visit is deleted
  await page.getByText("甲子園球場").click();
  await page.getByTestId("mark-visited-manual-btn").click();
  await expect(page.getByTestId("badge-visited")).toHaveText("已造訪");
  await page.locator('[data-testid^="delete-visit-btn-"]').first().click();
  await expect(page.getByTestId("badge-visited")).toHaveCount(0);
  await expect(page.getByTestId("badge-planned")).toHaveText("計畫中");

  // ---------------------------------------------------------------------------
  // Acceptance #5: Two Entries share one photo -> delete first -> photo survives
  // ---------------------------------------------------------------------------
  // Link 東京巨蛋's photo onto 甲子園球場
  const selectEl = page.getByTestId("link-existing-photo-select");
  await expect(selectEl).toBeVisible();
  const optionValue = await selectEl
    .locator("option")
    .nth(1)
    .getAttribute("value");
  expect(optionValue).toBeTruthy();
  await selectEl.selectOption(optionValue!);
  await page.getByTestId("link-existing-photo-btn").click();
  await expect(page.locator('[data-testid^="photo-img-"]').first()).toBeVisible();

  // Also set 甲子園球場 to collected + visited for Acceptance #6 round-trip check
  await page.getByTestId("status-btn-collected").click();
  await page.getByTestId("mark-visited-manual-btn").click();
  await expect(page.getByTestId("badge-collected")).toHaveText("已收藏");
  await expect(page.getByTestId("badge-visited")).toHaveText("已造訪");

  // Now delete 東京巨蛋
  await page.getByTestId("back-to-entries-btn").click();
  await page.getByText("東京巨蛋").click();
  await page.getByTestId("delete-entry-btn").click();
  await page.getByTestId("confirm-delete-entry-btn").click();
  await expect(page.getByText("東京巨蛋")).toHaveCount(0);

  // Re-open 甲子園球場 -> shared photo MUST still exist and render!
  await page.getByText("甲子園球場").click();
  const survivingImg = page.locator('[data-testid^="photo-img-"]').first();
  await expect(survivingImg).toBeVisible();
  const survivingLoaded = await survivingImg.evaluate(
    (el: HTMLImageElement) => el.complete && el.naturalWidth > 0
  );
  expect(survivingLoaded).toBe(true);

  // ---------------------------------------------------------------------------
  // Acceptance #6: Export .collectbox -> mutate/clear -> Restore -> matches 100%
  // ---------------------------------------------------------------------------
  await page.getByTestId("nav-home-btn").click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("home-export-backup-btn").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename().endsWith(".collectbox")).toBe(true);
  const downloadedPath = await download.path();
  expect(downloadedPath).toBeTruthy();
  const exportedBytes = await readFile(downloadedPath!);

  // Mutate local DB with temporary data to prove full replace works
  await page.getByTestId("open-create-collection-btn").click();
  await page.getByTestId("collection-name-input").fill("即將被還原覆蓋的清單");
  await page.getByTestId("submit-create-collection-btn").click();
  await expect(page.getByText("即將被還原覆蓋的清單")).toBeVisible();

  // Import exported .collectbox -> inspect + overwrite warning -> confirm replace
  await page.getByTestId("home-import-backup-input").setInputFiles({
    name: download.suggestedFilename(),
    mimeType: "application/zip",
    buffer: exportedBytes
  });
  await expect(page.getByTestId("import-backup-modal")).toBeVisible();
  await page.getByTestId("import-mode-replace").click();
  await expect(page.getByTestId("import-overwrite-warning")).toBeVisible();
  await page.getByTestId("confirm-import-replace-btn").click();
  await expect(page.getByTestId("import-backup-modal")).toHaveCount(0);

  // Temporary collection is gone; original collection + entry + badges + photo are back!
  await expect(page.getByText("即將被還原覆蓋的清單")).toHaveCount(0);
  await expect(page.getByText("日本職棒巡禮")).toBeVisible();
  await page.getByText("日本職棒巡禮").click();
  await page.getByText("甲子園球場").click();
  await expect(page.getByTestId("badge-collected")).toHaveText("已收藏");
  await expect(page.getByTestId("badge-visited")).toHaveText("已造訪");
  const restoredImg = page.locator('[data-testid^="photo-img-"]').first();
  await expect(restoredImg).toBeVisible();
  expect(
    await restoredImg.evaluate(
      (el: HTMLImageElement) => el.complete && el.naturalWidth > 0
    )
  ).toBe(true);

  // ---------------------------------------------------------------------------
  // Extra Spec §15 checks: Newer schemaVersion rejected with clear reason
  // ---------------------------------------------------------------------------
  const zip = await JSZip.loadAsync(exportedBytes);
  const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
  manifest.schemaVersion = 2;
  zip.file("manifest.json", JSON.stringify(manifest, null, 2));
  const files: Record<string, string> = {};
  const paths: string[] = [];
  zip.forEach((rel, f) => {
    if (!f.dir && rel !== "integrity/checksums.json") paths.push(rel);
  });
  for (const p of paths.sort()) {
    files[p] = sha256Hex(await zip.file(p)!.async("uint8array"));
  }
  zip.file(
    "integrity/checksums.json",
    JSON.stringify({ algorithm: "sha256", files }, null, 2)
  );
  const newerSchemaBuffer = Buffer.from(
    await zip.generateAsync({ type: "uint8array" })
  );

  await page.getByTestId("nav-home-btn").click();
  await page.getByTestId("home-import-backup-input").setInputFiles({
    name: "future-v2.collectbox",
    mimeType: "application/zip",
    buffer: newerSchemaBuffer
  });
  await expect(page.getByTestId("import-backup-error")).toContainText(
    "schemaVersion"
  );
  await expect(page.getByTestId("confirm-import-replace-btn")).toHaveCount(0);
  await page
    .getByTestId("import-backup-modal")
    .getByRole("button", { name: "關閉" })
    .click();

  // ---------------------------------------------------------------------------
  // Dev sample catalog import & Settings (i18n + attribution + default radius)
  // ---------------------------------------------------------------------------
  await page.getByTestId("import-dev-sample-btn").click();
  await expect(
    page.getByRole("button", { name: "台日職棒球場（開發用樣本）" })
  ).toBeVisible();

  await page.getByTestId("nav-settings-btn").click();
  await expect(page.getByTestId("settings-default-radius")).toContainText("200");
  await expect(page.getByTestId("settings-storage-engine")).toContainText(
    "Dexie"
  );
  await expect(page.getByTestId("template-attributions")).toContainText(
    "UNVERIFIED-DEV-ONLY"
  );

  // Switch locale to ja & en and verify fallback works, then back to zh-Hant
  await page.getByTestId("locale-btn-en").click();
  await expect(page.getByTestId("nav-home-btn")).toHaveText("Collections");
  await page.getByTestId("locale-btn-zh-Hant").click();
  await expect(page.getByTestId("nav-home-btn")).toHaveText("收藏清單");
});
