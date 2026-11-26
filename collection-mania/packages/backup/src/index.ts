import { exportCollectbox } from "./export.js";
import { importCollectboxReplace, inspectCollectbox } from "./import.js";
import type { BackupService, BackupServiceDeps } from "./types.js";

export * from "./types.js";
export * from "./export.js";
export * from "./import.js";

export function createBackupService(deps: BackupServiceDeps): BackupService {
  return {
    exportCollectbox: (options) => exportCollectbox(deps, options),
    inspectCollectbox: (input, options) => inspectCollectbox(input, options),
    importCollectboxReplace: (input, options) =>
      importCollectboxReplace(deps, input, options)
  };
}
