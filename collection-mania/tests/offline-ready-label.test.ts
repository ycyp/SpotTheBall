import { describe, expect, it } from "vitest";
import { offlineReadyMessageKey } from "../apps/web/src/lib/offline-ready-label.js";

describe("offlineReadyMessageKey (header storage-engine label)", () => {
  it("keeps the Dexie label for the web engine and uses the native SQLite key when that engine is in use", () => {
    expect(offlineReadyMessageKey("dexie")).toBe("common.offlineReady");
    expect(offlineReadyMessageKey("sqlite")).toBe("common.offlineReadySqlite");
  });
});
