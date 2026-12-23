import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { logger } from "@/lib/logger";

export function normalizeWindowsFolderPath(dirPath: string): string {
  const trimmed = dirPath.trim();
  if (!trimmed) return "";

  const isUnc = trimmed.startsWith("\\\\") || trimmed.startsWith("//");
  let normalized = trimmed.replace(/\//g, "\\");
  normalized = normalized.replace(/\\+/g, "\\");
  if (isUnc && !normalized.startsWith("\\\\")) {
    normalized = `\\${normalized}`;
  }

  // Strip trailing backslashes except for drive roots like C:\
  if (/^[a-zA-Z]:\\$/.test(normalized)) {
    return normalized;
  }
  normalized = normalized.replace(/\\+$/, "");
  if (/^[a-zA-Z]:$/.test(normalized)) {
    return `${normalized}\\`;
  }
  return normalized;
}

export function openFolderInExplorer(dirPath: string): boolean {
  const cleanPath = dirPath?.trim();
  if (!cleanPath || !existsSync(cleanPath)) {
    logger.warn("explorer", `Folder does not exist or empty: ${cleanPath}`);
    return false;
  }

  const platform = process.platform;

  if (platform === "win32") {
    const winPath = normalizeWindowsFolderPath(resolve(cleanPath));
    const sysRoot = process.env.SystemRoot || process.env.WINDIR || "C:\\Windows";
    const explorerCandidate = join(sysRoot, "explorer.exe");
    const explorerBin = existsSync(explorerCandidate) ? explorerCandidate : "explorer.exe";

    try {
      const proc = spawn(explorerBin, [winPath], {
        stdio: "ignore",
        detached: true,
        windowsHide: true,
      });
      proc.on("error", (err) => {
        logger.error("explorer", `explorer.exe failed for ${winPath}, falling back to cmd:`, err);
        try {
          const fallback = spawn("cmd.exe", ["/c", "start", '""', winPath], {
            stdio: "ignore",
            detached: true,
            windowsHide: true,
          });
          fallback.on("error", (fallbackErr) => {
            logger.error("explorer", `cmd fallback failed for ${winPath}:`, fallbackErr);
          });
          fallback.unref();
        } catch (fallbackErr) {
          logger.error("explorer", `Exception in cmd fallback for ${winPath}:`, fallbackErr);
        }
      });
      proc.unref();
      return true;
    } catch (err) {
      logger.error("explorer", `Exception opening folder ${winPath}:`, err);
      return false;
    }
  }

  const cmd = platform === "darwin" ? "open" : "xdg-open";
  const args = [cleanPath];

  try {
    const proc = spawn(cmd, args, { stdio: "ignore", detached: true });
    proc.on("error", (err) => {
      logger.error("explorer", `Failed to open folder ${cleanPath}:`, err);
    });
    proc.unref();
    return true;
  } catch (err) {
    logger.error("explorer", `Exception opening folder ${cleanPath}:`, err);
    return false;
  }
}
