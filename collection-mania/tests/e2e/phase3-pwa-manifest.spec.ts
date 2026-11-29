import { expect, test } from "@playwright/test";

test("Phase 3 PWA: static export exposes manifest.webmanifest, icons, and static-shell-only sw.js", async ({
  page,
  request
}) => {
  await page.goto("/");
  await expect(page.getByTestId("home-view")).toBeVisible();

  // 1. Static HTML includes <link rel="manifest" href="/manifest.webmanifest">
  const manifestLink = page.locator('link[rel="manifest"]');
  await expect(manifestLink).toHaveCount(1);
  const href = await manifestLink.getAttribute("href");
  expect(href).toBe("/manifest.webmanifest");

  // 2. /manifest.webmanifest responds 200 with required PWA fields
  const manifestRes = await request.get("/manifest.webmanifest");
  expect(manifestRes.status()).toBe(200);
  const manifest = await manifestRes.json();
  expect(manifest.name).toBe("收集狂 Collection Mania");
  expect(manifest.display).toBe("standalone");
  expect(manifest.lang).toBe("zh-Hant");
  expect(Array.isArray(manifest.icons)).toBe(true);
  expect(manifest.icons.length).toBeGreaterThan(0);

  // 3. Icon referenced by manifest is reachable (HTTP 200)
  const iconRes = await request.get(manifest.icons[0].src);
  expect(iconRes.status()).toBe(200);

  // 4. Static-shell-only Service Worker is served (HTTP 200)
  const swRes = await request.get("/sw.js");
  expect(swRes.status()).toBe(200);
  const swText = await swRes.text();
  expect(swText).toContain("SHELL_CACHE_NAME");
  expect(swText).not.toContain("indexedDB.open");
});
