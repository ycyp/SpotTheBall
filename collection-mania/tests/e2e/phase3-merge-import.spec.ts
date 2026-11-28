import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const SAMPLE_PNG_BUFFER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

test("Phase 3 Import UI: Merge (no conflicts), Replace, and Conflict Resolution", async ({
  browser
}) => {
  // ---------------------------------------------------------------------------
  // 1. Merge with NO conflicts (two independent devices)
  // ---------------------------------------------------------------------------
  const ctxA = await browser.newContext({ acceptDownloads: true });
  const ctxB = await browser.newContext({ acceptDownloads: true });
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  try {
    // Device A creates local-only collection (never exports yet so appSettings untouched)
    await pageA.goto("/");
    await pageA.getByTestId("open-create-collection-btn").click();
    await pageA.getByTestId("collection-name-input").fill("本機原清單");
    await pageA.getByTestId("submit-create-collection-btn").click();
    await expect(pageA.getByText("本機原清單")).toBeVisible();

    // Device B creates another collection + entry + photo, then exports backup-b.collectbox
    await pageB.goto("/");
    await pageB.getByTestId("open-create-collection-btn").click();
    await pageB.getByTestId("collection-name-input").fill("備份新清單");
    await pageB.getByTestId("submit-create-collection-btn").click();
    await pageB.getByText("備份新清單").click();
    await pageB.getByTestId("open-create-entry-btn").click();
    await pageB.getByTestId("entry-title-input").fill("備份新項目");
    await pageB.getByTestId("submit-create-entry-btn").click();
    await pageB.getByText("備份新項目").click();
    await pageB.getByTestId("upload-photo-input").setInputFiles({
      name: "remote.png",
      mimeType: "image/png",
      buffer: SAMPLE_PNG_BUFFER
    });
    await expect(
      pageB.locator('[data-testid^="photo-img-"]').first()
    ).toBeVisible();

    await pageB.getByTestId("nav-home-btn").click();
    const dlBPromise = pageB.waitForEvent("download");
    await pageB.getByTestId("home-export-backup-btn").click();
    const dlB = await dlBPromise;
    const backupBBytes = await readFile((await dlB.path())!);

    // Device A imports backup-b.collectbox:
    // Must require explicit mode selection (neither confirm button visible initially)
    await pageA.getByTestId("home-import-backup-input").setInputFiles({
      name: dlB.suggestedFilename(),
      mimeType: "application/zip",
      buffer: backupBBytes
    });
    await expect(pageA.getByTestId("import-backup-modal")).toBeVisible();
    await expect(pageA.getByTestId("confirm-import-replace-btn")).toHaveCount(0);
    await expect(pageA.getByTestId("confirm-import-merge-btn")).toHaveCount(0);

    // Choose Merge -> no conflicts -> apply
    await pageA.getByTestId("import-mode-merge").click();
    await expect(pageA.getByTestId("merge-no-conflicts")).toBeVisible();
    await expect(pageA.getByTestId("confirm-import-merge-btn")).toBeEnabled();
    await pageA.getByTestId("confirm-import-merge-btn").click();
    await expect(pageA.getByTestId("import-backup-modal")).toHaveCount(0);

    // Both local original collection AND incoming collection + photo exist!
    await expect(pageA.getByText("本機原清單")).toBeVisible();
    await expect(pageA.getByText("備份新清單")).toBeVisible();
    await pageA.getByText("備份新清單").click();
    await pageA.getByText("備份新項目").click();
    const mergedImg = pageA.locator('[data-testid^="photo-img-"]').first();
    await expect(mergedImg).toBeVisible();
    expect(
      await mergedImg.evaluate(
        (el: HTMLImageElement) => el.complete && el.naturalWidth > 0
      )
    ).toBe(true);

    // -------------------------------------------------------------------------
    // 2. Explicit Replace Mode still wipes unrelated local data
    // -------------------------------------------------------------------------
    await pageA.getByTestId("nav-settings-btn").click();
    await pageA.getByTestId("settings-import-input").setInputFiles({
      name: dlB.suggestedFilename(),
      mimeType: "application/zip",
      buffer: backupBBytes
    });
    await expect(pageA.getByTestId("import-backup-modal")).toBeVisible();
    await pageA.getByTestId("import-mode-replace").click();
    await expect(pageA.getByTestId("import-overwrite-warning")).toBeVisible();
    await pageA.getByTestId("confirm-import-replace-btn").click();
    await expect(pageA.getByTestId("import-backup-modal")).toHaveCount(0);

    await expect(pageA.getByText("本機原清單")).toHaveCount(0);
    await expect(pageA.getByText("備份新清單")).toBeVisible();

    // -------------------------------------------------------------------------
    // 3. Both-edited Conflict -> list conflicts, block until all resolved,
    //    choose Local for Entry 1 & Incoming for Entry 2 -> apply succeeds!
    // -------------------------------------------------------------------------
    // Seed shared base on Device A with two entries
    await pageA.getByTestId("open-create-collection-btn").click();
    await pageA.getByTestId("collection-name-input").fill("雙向衝突清單");
    await pageA.getByTestId("submit-create-collection-btn").click();
    await pageA.getByText("雙向衝突清單").click();

    await pageA.getByTestId("open-create-entry-btn").click();
    await pageA.getByTestId("entry-title-input").fill("衝突項目甲");
    await pageA.getByTestId("submit-create-entry-btn").click();

    await pageA.getByTestId("open-create-entry-btn").click();
    await pageA.getByTestId("entry-title-input").fill("衝突項目乙");
    await pageA.getByTestId("submit-create-entry-btn").click();

    await pageA.getByTestId("nav-home-btn").click();
    const baseDlPromise = pageA.waitForEvent("download");
    await pageA.getByTestId("home-export-backup-btn").click();
    const baseDl = await baseDlPromise;
    const baseBytes = await readFile((await baseDl.path())!);

    // Sync Device B to exact same base via Replace
    await pageB.getByTestId("nav-home-btn").click();
    await pageB.getByTestId("home-import-backup-input").setInputFiles({
      name: baseDl.suggestedFilename(),
      mimeType: "application/zip",
      buffer: baseBytes
    });
    await pageB.getByTestId("import-mode-replace").click();
    await pageB.getByTestId("confirm-import-replace-btn").click();
    await expect(pageB.getByTestId("import-backup-modal")).toHaveCount(0);

    // Edit both entries on Device B (Incoming side)
    await pageB.getByText("雙向衝突清單").click();
    await pageB.getByText("衝突項目甲").click();
    await pageB.getByTestId("status-btn-planned").click();
    await expect(pageB.getByTestId("badge-planned")).toHaveText("計畫中");
    await pageB.getByTestId("detail-notes-textarea").fill("備份版甲備註");
    await pageB.getByTestId("save-entry-notes-btn").click();
    await expect(pageB.getByTestId("app-toast")).toContainText("已儲存項目設定");

    await pageB.getByTestId("back-to-entries-btn").click();
    await pageB.getByText("衝突項目乙").click();
    await pageB.getByTestId("status-btn-collected").click();
    await expect(pageB.getByTestId("badge-collected")).toHaveText("已收藏");
    await pageB.getByTestId("detail-notes-textarea").fill("備份版乙備註");
    await pageB.getByTestId("save-entry-notes-btn").click();
    await expect(pageB.getByTestId("app-toast")).toContainText("已儲存項目設定");

    await pageB.getByTestId("nav-home-btn").click();
    const editedDlPromise = pageB.waitForEvent("download");
    await pageB.getByTestId("home-export-backup-btn").click();
    const editedDl = await editedDlPromise;
    const editedRemoteBytes = await readFile((await editedDl.path())!);

    // Edit both entries differently on Device A (Local side)
    await pageA.getByText("雙向衝突清單").click();
    await pageA.getByText("衝突項目甲").click();
    await pageA.getByTestId("status-btn-collected").click();
    await expect(pageA.getByTestId("badge-collected")).toHaveText("已收藏");
    await pageA.getByTestId("detail-notes-textarea").fill("本機版甲備註");
    await pageA.getByTestId("save-entry-notes-btn").click();
    await expect(pageA.getByTestId("app-toast")).toContainText("已儲存項目設定");

    await pageA.getByTestId("back-to-entries-btn").click();
    await pageA.getByText("衝突項目乙").click();
    await pageA.getByTestId("status-btn-planned").click();
    await expect(pageA.getByTestId("badge-planned")).toHaveText("計畫中");
    await pageA.getByTestId("detail-notes-textarea").fill("本機版乙備註");
    await pageA.getByTestId("save-entry-notes-btn").click();
    await expect(pageA.getByTestId("app-toast")).toContainText("已儲存項目設定");

    // Import remote-edited backup on Device A in Merge mode -> conflicts listed!
    await pageA.getByTestId("nav-home-btn").click();
    await pageA.getByTestId("home-import-backup-input").setInputFiles({
      name: editedDl.suggestedFilename(),
      mimeType: "application/zip",
      buffer: editedRemoteBytes
    });
    await pageA.getByTestId("import-mode-merge").click();

    const conflictList = pageA.getByTestId("merge-conflict-list");
    await expect(conflictList).toBeVisible();
    // Apply button MUST be disabled until every conflict has a selection
    await expect(pageA.getByTestId("confirm-import-merge-btn")).toBeDisabled();

    // Resolve each conflict card:
    // - 衝突項目甲 -> choose Local
    // - 衝突項目乙 -> choose Incoming
    // - any other conflict (e.g. appSettings.lastBackupAt) -> choose Local
    const conflictCards = conflictList.locator('[data-testid^="conflict-row-"]');
    const count = await conflictCards.count();
    expect(count).toBeGreaterThanOrEqual(2);

    for (let i = 0; i < count; i += 1) {
      const card = conflictCards.nth(i);
      const text = await card.innerText();
      if (text.includes("衝突項目乙")) {
        await card.getByTestId("conflict-choose-incoming").click();
      } else {
        await card.getByTestId("conflict-choose-local").click();
      }
    }

    await expect(pageA.getByTestId("confirm-import-merge-btn")).toBeEnabled();
    await pageA.getByTestId("confirm-import-merge-btn").click();
    await expect(pageA.getByTestId("import-backup-modal")).toHaveCount(0);

    // Verify resolved values in UI:
    // 衝突項目甲 kept Local ("本機版甲備註", status collected)
    // 衝突項目乙 took Incoming ("備份版乙備註", status collected)
    await pageA.getByText("雙向衝突清單").click();
    await pageA.getByText("衝突項目甲").click();
    await expect(pageA.getByTestId("badge-collected")).toHaveText("已收藏");
    await expect(pageA.getByTestId("detail-notes-textarea")).toHaveValue(
      "本機版甲備註"
    );

    await pageA.getByTestId("back-to-entries-btn").click();
    await pageA.getByText("衝突項目乙").click();
    await expect(pageA.getByTestId("badge-collected")).toHaveText("已收藏");
    await expect(pageA.getByTestId("detail-notes-textarea")).toHaveValue(
      "備份版乙備註"
    );
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});
