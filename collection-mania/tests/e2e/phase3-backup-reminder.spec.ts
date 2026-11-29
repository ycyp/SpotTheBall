import { expect, test } from "@playwright/test";

test("Phase 3 Backup Reminder: hidden when empty, shown with entries & no lastBackupAt, dismissible for session only, and disappears after export", async ({
  page
}) => {
  await page.goto("/");
  await expect(page.getByTestId("home-view")).toBeVisible();
  await expect(page.getByTestId("home-empty-state")).toBeVisible();

  // 1. Empty DB (0 entries, 0 media) -> banner must NOT appear on Home or Settings
  await expect(page.getByTestId("backup-reminder-banner")).toHaveCount(0);
  await page.getByTestId("nav-settings-btn").click();
  await expect(page.getByTestId("settings-view")).toBeVisible();
  await expect(page.getByTestId("backup-reminder-banner")).toHaveCount(0);
  await expect(page.getByTestId("settings-last-backup-at")).toContainText(
    "尚未備份"
  );

  // 2. Create a collection + 1 entry (still no lastBackupAt) -> banner appears on Home AND Settings
  await page.getByTestId("nav-home-btn").click();
  await page.getByTestId("open-create-collection-btn").click();
  await page.getByTestId("collection-name-input").fill("備份提醒測試清單");
  await page.getByTestId("submit-create-collection-btn").click();
  await page.getByText("備份提醒測試清單").click();

  await page.getByTestId("open-create-entry-btn").click();
  await page.getByTestId("entry-title-input").fill("松江城");
  await page.getByTestId("submit-create-entry-btn").click();
  await expect(page.getByText("松江城")).toBeVisible();

  await page.getByTestId("nav-home-btn").click();
  await expect(page.getByTestId("backup-reminder-banner")).toBeVisible();

  await page.getByTestId("nav-settings-btn").click();
  await expect(page.getByTestId("backup-reminder-banner")).toBeVisible();

  // 3. "稍後再說" dismisses for current session only (both Home & Settings),
  //    and reappears after reload (no persistent "never remind" DB flag)
  await page.getByTestId("backup-reminder-dismiss-btn").click();
  await expect(page.getByTestId("backup-reminder-banner")).toHaveCount(0);
  await page.getByTestId("nav-home-btn").click();
  await expect(page.getByTestId("backup-reminder-banner")).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId("home-view")).toBeVisible();
  await expect(page.getByTestId("backup-reminder-banner")).toBeVisible();

  // 4. Clicking export inside the reminder banner exports .collectbox, updates lastBackupAt,
  //    and hides the banner immediately on Home, Settings, and after reload
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("backup-reminder-export-btn").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.collectbox$/);

  await expect(page.getByTestId("backup-reminder-banner")).toHaveCount(0);

  await page.getByTestId("nav-settings-btn").click();
  await expect(page.getByTestId("backup-reminder-banner")).toHaveCount(0);
  await expect(page.getByTestId("settings-last-backup-at")).not.toContainText(
    "尚未備份"
  );

  await page.reload();
  await expect(page.getByTestId("home-view")).toBeVisible();
  await expect(page.getByText("備份提醒測試清單")).toBeVisible();
  await expect(page.getByTestId("backup-reminder-banner")).toHaveCount(0);
});
