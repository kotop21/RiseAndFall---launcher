import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { getLauncherDownloadUrl } from "@/lib/api";
import { getDevArgs, isDevMode } from "@/lib/dev";
import type { ReleaseItem } from "@/lib/github/types";
import { logger } from "@/lib/logger";
import { isWindows } from "@/lib/utils/os";

import type { UpdateOptions, UpdateResult } from "./types";

export { isDevMode };

export const UPDATER_EXE_NAME = "raf-launcher.exe";

export function resolveDownloadUrl(release: ReleaseItem): string | null {
  if (release.downloadUrl) {
    return release.downloadUrl;
  }

  if (release.assets && release.assets.length > 0) {
    const zipAsset = release.assets.find((a) => a.name.toLowerCase().endsWith(".zip"));
    if (zipAsset?.downloadUrl) return zipAsset.downloadUrl;

    const exeAsset = release.assets.find((a) => a.name.toLowerCase().endsWith(".exe"));
    if (exeAsset?.downloadUrl) return exeAsset.downloadUrl;
  }

  return getLauncherDownloadUrl("portable");
}

/**
 * Resolves the path to the Go bootstrapper/auto-updater (raf-launcher.exe).
 */
export function getUpdaterExePath(): string {
  const envOverride = process.env.RAF_UPDATER_PATH?.trim();
  if (envOverride) {
    return resolve(envOverride);
  }

  const execDir = dirname(process.execPath);
  const inParent = join(execDir, "..", UPDATER_EXE_NAME);
  if (existsSync(inParent)) {
    return inParent;
  }

  const nextToExec = join(execDir, UPDATER_EXE_NAME);
  if (existsSync(nextToExec)) {
    return nextToExec;
  }

  return inParent;
}

/**
 * Returns true when running in dev mode, on non-Windows platforms, or when
 * launched with a handoff token from raf-launcher.exe.
 */
export function hasBootstrapperHandoff(): boolean {
  if (isDevMode() || !isWindows()) {
    return true;
  }
  return Boolean(process.env.RAF_BOOTSTRAPPER_TOKEN?.trim());
}

/**
 * Enforces launching app/raf-core.exe through raf-launcher.exe in production Windows builds.
 * If launched directly without a handoff token, redirects to raf-launcher.exe and exits.
 */
export function ensureLaunchedByBootstrapper(): boolean {
  if (hasBootstrapperHandoff()) {
    return true;
  }

  const updaterPath = getUpdaterExePath();
  if (existsSync(updaterPath)) {
    logger.info("updater", `Redirecting direct launch to bootstrapper: ${updaterPath}`);
    try {
      const child = spawn(updaterPath, process.argv.slice(1), {
        detached: true,
        stdio: "ignore",
        windowsHide: false,
      });
      child.unref();
      process.exit(0);
    } catch (err) {
      logger.error("updater", "Failed to redirect launch to bootstrapper:", err);
      process.exit(1);
    }
  }

  logger.error("updater", `Bootstrapper not found at ${updaterPath}; refusing direct launch.`);
  process.exit(1);
}

/**
 * Hands off updating to the external Go bootstrapper (raf-launcher.exe).
 */
export async function updateLauncher(
  release: ReleaseItem,
  options?: UpdateOptions,
): Promise<UpdateResult> {
  const onProgress = options?.onProgress;
  const downloadUrl = resolveDownloadUrl(release);

  onProgress?.({
    phase: "applying",
    message: "Starting updater...",
  });

  if (isDevMode() && !getDevArgs().allowSelfUpdate) {
    logger.info(
      "updater",
      `Dev mode active. Would hand off update ${release.version} to raf-launcher.exe (${downloadUrl ?? "default"})`,
    );
    onProgress?.({
      phase: "completed",
      message: "Dev handoff simulated",
    });
    return {
      success: true,
      isDev: true,
    };
  }

  if (!isWindows()) {
    return {
      success: false,
      error: "Self-update is only supported on Windows",
    };
  }

  const updaterPath = getUpdaterExePath();
  if (!existsSync(updaterPath)) {
    logger.error("updater", `Bootstrapper executable not found: ${updaterPath}`);
    return {
      success: false,
      error: `Updater executable not found: ${UPDATER_EXE_NAME}`,
    };
  }

  const args = ["--update", "--wait-pid", String(process.pid)];
  if (downloadUrl) {
    args.push("--url", downloadUrl);
  }
  if (release.version) {
    args.push("--version", release.version);
  }

  try {
    logger.info("updater", `Spawning bootstrapper for update: ${updaterPath} ${args.join(" ")}`);
    const proc = spawn(updaterPath, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    proc.unref();

    setTimeout(() => {
      process.exit(0);
    }, 150);

    return {
      success: true,
      isDev: false,
    };
  } catch (err) {
    logger.error("updater", "Failed spawning bootstrapper for update:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
