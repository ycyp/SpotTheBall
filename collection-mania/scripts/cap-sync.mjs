import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function runPnpm(args) {
  const npmExecPath = process.env.npm_execpath;
  const isJsScript = Boolean(npmExecPath && /\.(c|m)?js$/i.test(npmExecPath));
  const cmd = isJsScript ? process.execPath : npmExecPath || "pnpm";
  const fullArgs = isJsScript ? [npmExecPath, ...args] : args;

  const result = spawnSync(cmd, fullArgs, {
    cwd: rootDir,
    stdio: "inherit",
    shell: !npmExecPath && process.platform === "win32"
  });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log("[cap:sync] Step 1/2: Building static web export (@collection-mania/web)...");
runPnpm(["--filter", "@collection-mania/web", "run", "build"]);

console.log("[cap:sync] Step 2/2: Running Capacitor sync (@collection-mania/mobile)...");
runPnpm(["--filter", "@collection-mania/mobile", "run", "cap:sync"]);
