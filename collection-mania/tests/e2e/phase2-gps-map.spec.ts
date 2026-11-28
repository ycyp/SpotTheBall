import { expect, test } from "@playwright/test";

test("Phase 2 GPS check-in, MapLibre Global/Collection maps, Timeline & Settings", async ({
  page,
  context
}) => {
  await context.grantPermissions(["geolocation"]);
  // Position ~44m north of Tokyo Dome (35.7056, 139.7519)
  await context.setGeolocation({
    latitude: 35.706,
    longitude: 139.7519,
    accuracy: 12
  });

  await page.goto("/");
  await expect(page.getByTestId("home-view")).toBeVisible();

  // 1. Import dev baseball stadiums sample (18 stadiums with coordinates)
  await page.getByTestId("import-dev-sample-btn").click();
  await expect(
    page.getByRole("button", { name: "台日職棒球場（開發用樣本）" })
  ).toBeVisible();

  // Also create a non-location collection & entry (must NOT appear on map)
  await page.getByTestId("open-create-collection-btn").click();
  await page.getByTestId("collection-name-input").fill("模型收藏");
  await page.getByTestId("submit-create-collection-btn").click();
  await page.getByRole("button", { name: "模型收藏" }).click();
  await page.getByTestId("open-create-entry-btn").click();
  await page.getByTestId("entry-title-input").fill("無座標鋼彈模型");
  await page.getByTestId("submit-create-entry-btn").click();
  await expect(page.getByText("無座標鋼彈模型")).toBeVisible();

  // 2. Global Map shows the 18 stadiums with coordinates and excludes non-location entry
  await page.getByTestId("nav-map-btn").click();
  await expect(page.getByTestId("map-view")).toBeVisible();
  await expect(page.getByTestId("map-attribution")).toContainText(
    "OpenStreetMap"
  );
  await expect(page.getByTestId("map-marker-count")).toContainText("18");
  await expect(page.getByText("無座標鋼彈模型")).toHaveCount(0);

  // Verify markers render on MapLibre canvas, filter map to 東京巨蛋 so markers don't overlap at overview zoom, then click the map marker
  await expect(page.locator('button[aria-label="東京巨蛋"]').first()).toBeVisible();
  await page.getByTestId("map-search-input").fill("東京巨蛋");
  await expect(page.getByTestId("map-marker-count")).toContainText("1");
  const tokyoDomeMarker = page.locator('button[aria-label="東京巨蛋"]').first();
  await expect(tokyoDomeMarker).toBeVisible();
  await tokyoDomeMarker.click();
  await expect(page.getByTestId("entry-detail-view")).toBeVisible();
  await expect(page.getByTestId("detail-entry-title")).toHaveText("東京巨蛋");

  // 3. Eligible GPS check-in on a collected entry -> GPS Visit created, status stays collected
  await page.getByTestId("status-btn-collected").click();
  await page.getByTestId("visit-notes-input").fill("東京巨蛋場外 GPS 打卡");
  await page.getByTestId("mark-visited-gps-btn").click();

  await expect(page.getByTestId("badge-collected")).toHaveText("已收藏");
  await expect(page.getByTestId("badge-visited")).toHaveText("已造訪");
  await expect(
    page.locator('[data-testid^="visit-method-"]').first()
  ).toHaveText("GPS 打卡");
  await expect(
    page.locator('[data-testid^="visit-distance-"]').first()
  ).toBeVisible();
  await expect(
    page.locator('[data-testid^="visit-accuracy-"]').first()
  ).toBeVisible();

  // Honest GPS check: must NOT claim verified presence / unforgeable proof
  const detailText = await page.getByTestId("entry-detail-view").innerText();
  expect(detailText).not.toContain("已驗證到場");
  expect(detailText).not.toContain("絕對無法偽造");

  // 4. Too-far GPS check-in on Koshien (~400km away) -> rejected with details -> manual fallback
  await page.getByTestId("back-to-entries-btn").click();
  await page.getByRole("button", { name: "阪神甲子園球場" }).click();
  await page.getByTestId("status-btn-planned").click();
  await page.getByTestId("mark-visited-gps-btn").click();

  await expect(page.getByTestId("gps-checkin-error")).toBeVisible();
  await expect(page.getByTestId("gps-checkin-error")).toContainText("距離目標");
  await expect(page.getByTestId("gps-checkin-error")).toContainText("300");
  await expect(page.locator('[data-testid^="visit-row-"]')).toHaveCount(0);

  // Switch to manual check-in via fallback button
  await page.getByTestId("gps-fallback-manual-btn").click();
  await expect(page.getByTestId("gps-checkin-error")).toHaveCount(0);
  await expect(
    page.locator('[data-testid^="visit-method-"]').first()
  ).toHaveText("手動打卡");
  await expect(page.getByTestId("badge-visited")).toHaveText("已造訪");

  // 5. Single Collection Map + filters (visited / collected)
  await page.getByTestId("back-to-entries-btn").click();
  await page.getByTestId("open-collection-map-btn").click();
  await expect(page.getByTestId("map-view")).toBeVisible();
  await expect(page.getByTestId("map-marker-count")).toContainText("18");

  await page.getByTestId("map-visited-filter").selectOption("visited");
  await expect(page.getByTestId("map-marker-count")).toContainText("2");

  await page.getByTestId("map-status-filter").selectOption("collected");
  await expect(page.getByTestId("map-marker-count")).toContainText("1");
  await expect(page.getByTestId("map-entry-list")).toContainText("東京巨蛋");

  // 6. Travel Timeline lists GPS & Manual visits, links to Map, and deleting Visit updates Map & preserves collected
  await page.getByTestId("nav-timeline-btn").click();
  await expect(page.getByTestId("timeline-view")).toBeVisible();
  const timelineItems = page.locator('[data-testid^="timeline-item-"]');
  await expect(timelineItems).toHaveCount(2);
  await expect(page.getByTestId("timeline-list")).toContainText("GPS 打卡");
  await expect(page.getByTestId("timeline-list")).toContainText("手動打卡");

  // Locate 東京巨蛋 on Map from Timeline
  const tokyoTimelineCard = timelineItems.filter({ hasText: "東京巨蛋" }).first();
  await tokyoTimelineCard
    .locator('[data-testid^="timeline-locate-"]')
    .click();
  await expect(page.getByTestId("map-view")).toBeVisible();
  await expect(page.getByTestId("map-focus-banner")).toContainText("東京巨蛋");

  // Back to Timeline -> delete 東京巨蛋's GPS Visit -> collected stays intact!
  await page.getByTestId("nav-timeline-btn").click();
  await timelineItems
    .filter({ hasText: "東京巨蛋" })
    .first()
    .locator('[data-testid^="timeline-delete-visit-"]')
    .click();
  await expect(timelineItems).toHaveCount(1);

  // Confirm 東京巨蛋 lost visited badge while keeping collected intact
  await page.getByTestId("nav-home-btn").click();
  await page.getByRole("button", { name: "台日職棒球場（開發用樣本）" }).click();
  await page.getByRole("button", { name: "東京巨蛋" }).click();
  await expect(page.getByTestId("badge-visited")).toHaveCount(0);
  await expect(page.getByTestId("badge-collected")).toHaveText("已收藏");

  // 7. Settings: edit default check-in radius & accuracy
  await page.getByTestId("nav-settings-btn").click();
  await expect(page.getByTestId("settings-default-radius")).toContainText("200");
  await expect(page.getByTestId("settings-default-accuracy")).toContainText("50");

  await page.getByTestId("settings-radius-input").fill("250");
  await page.getByTestId("settings-accuracy-input").fill("40");
  await page.getByTestId("settings-save-checkin-btn").click();
  await expect(page.getByTestId("settings-default-radius")).toContainText("250");
  await expect(page.getByTestId("settings-default-accuracy")).toContainText("40");
});
