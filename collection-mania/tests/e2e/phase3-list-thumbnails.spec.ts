import { expect, test } from "@playwright/test";

// Valid 1x1 red PNG for offline photo upload
const SAMPLE_PNG_BUFFER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

test("Phase 3 List Thumbnails: entry list shows thumbnail via getThumbnailBlob, empty entries have none, and detail keeps original photo-img-*", async ({
  page
}) => {
  await page.goto("/");
  await expect(page.getByTestId("home-view")).toBeVisible();
  await expect(page.getByTestId("home-empty-state")).toBeVisible();

  // Create collection + two entries (one will get a photo, one stays photo-less)
  await page.getByTestId("open-create-collection-btn").click();
  await page.getByTestId("collection-name-input").fill("列表縮圖測試清單");
  await page.getByTestId("submit-create-collection-btn").click();
  await page.getByText("列表縮圖測試清單").click();

  await page.getByTestId("open-create-entry-btn").click();
  await page.getByTestId("entry-title-input").fill("有照片項目");
  await page.getByTestId("submit-create-entry-btn").click();

  await page.getByTestId("open-create-entry-btn").click();
  await page.getByTestId("entry-title-input").fill("無照片項目");
  await page.getByTestId("submit-create-entry-btn").click();

  await expect(page.getByText("有照片項目")).toBeVisible();
  await expect(page.getByText("無照片項目")).toBeVisible();

  // Initially neither entry has a thumbnail
  await expect(page.locator('[data-testid^="entry-thumb-"]')).toHaveCount(0);

  // 1. Open detail of "有照片項目", attach a photo, confirm original photo-img-* loads
  await page.getByText("有照片項目").click();
  await expect(page.getByTestId("entry-detail-view")).toBeVisible();

  await page.getByTestId("upload-photo-input").setInputFiles({
    name: "sample.png",
    mimeType: "image/png",
    buffer: SAMPLE_PNG_BUFFER
  });
  const detailImg = page.locator('[data-testid^="photo-img-"]').first();
  await expect(detailImg).toBeVisible();
  expect(
    await detailImg.evaluate(
      (el: HTMLImageElement) => el.complete && el.naturalWidth > 0
    )
  ).toBe(true);

  // Return to entries list -> "有照片項目" row shows entry-thumb-* with naturalWidth > 0;
  // "無照片項目" row has NO entry-thumb-*
  await page.getByTestId("back-to-entries-btn").click();
  await expect(page.getByTestId("entries-view")).toBeVisible();

  const rowWithPhoto = page
    .locator('[data-testid^="entry-row-"]')
    .filter({ hasText: "有照片項目" });
  const rowWithoutPhoto = page
    .locator('[data-testid^="entry-row-"]')
    .filter({ hasText: "無照片項目" });

  const entryThumb = rowWithPhoto.locator('[data-testid^="entry-thumb-"]');
  await expect(entryThumb).toHaveCount(1);
  await expect(entryThumb).toBeVisible();
  expect(
    await entryThumb.evaluate(
      (el: HTMLImageElement) => el.complete && el.naturalWidth > 0
    )
  ).toBe(true);

  await expect(
    rowWithoutPhoto.locator('[data-testid^="entry-thumb-"]')
  ).toHaveCount(0);

  // 2. Re-open detail -> original photo-img-* is still rendered via getPhotoBlob
  await rowWithPhoto.click();
  await expect(page.getByTestId("entry-detail-view")).toBeVisible();
  const detailImgAfter = page.locator('[data-testid^="photo-img-"]').first();
  await expect(detailImgAfter).toBeVisible();
  expect(
    await detailImgAfter.evaluate(
      (el: HTMLImageElement) => el.complete && el.naturalWidth > 0
    )
  ).toBe(true);

  // 3. Home collection card stays text-only (no auto-written coverMediaId)
  await page.getByTestId("nav-home-btn").click();
  await expect(page.getByTestId("home-view")).toBeVisible();
  await expect(page.locator('[data-testid^="collection-thumb-"]')).toHaveCount(
    0
  );
});
