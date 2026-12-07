import type { MessageKey } from "@collection-mania/i18n";
import type { RuntimeStorageEngine } from "./native-storage-bootstrap";

/** Header subtitle key, using the same runtime.storageEngine source as Settings. */
export function offlineReadyMessageKey(
  engine: RuntimeStorageEngine
): MessageKey {
  return engine === "sqlite"
    ? "common.offlineReadySqlite"
    : "common.offlineReady";
}
