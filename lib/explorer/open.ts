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

function tryPowerShellOpenFallback(sysRoot: string, winPath: string): void {
  const psCandidate = join(sysRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const psBin = existsSync(psCandidate) ? psCandidate : "powershell.exe";
  const escaped = winPath.replace(/'/g, "''");

  try {
    const fallback = spawn(
      psBin,
      [
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        `Start-Process -FilePath '${escaped}'`,
      ],
      {
        stdio: "ignore",
        detached: true,
        windowsHide: true,
      },
    );
    fallback.on("error", (err) => {
      logger.error("explorer", `PowerShell fallback failed for ${winPath}:`, err);
    });
    fallback.unref();
  } catch (err) {
    logger.error("explorer", `Exception in PowerShell fallback for ${winPath}:`, err);
  }
}

export function openFolderInExplorer(dirPath: string): boolean {
  const cleanPath = dirPath?.trim();
  if (!cleanPath || !existsSync(cleanPath)) {
    logger.warn("explorer", `Folder does not exist or empty: ${cleanPath}`);
    return false;
  }

  const platform = process.platform;

  if (platform === "win32") {
    const winPath = normalizeWindowsFolderPath(resolve(cleanPath)).replace(/"/g, "");
    const sysRoot = process.env.SystemRoot || process.env.WINDIR || "C:\\Windows";
    const cmdCandidate = join(sysRoot, "System32", "cmd.exe");
    const cmdBin = existsSync(cmdCandidate) ? cmdCandidate : "cmd.exe";

    logger.info("explorer", `Opening folder (win32): ${winPath}`);

    try {
      let stderr = "";
      let fallbackUsed = false;
      const runFallback = () => {
        if (fallbackUsed) return;
        fallbackUsed = true;
        tryPowerShellOpenFallback(sysRoot, winPath);
      };

      const proc = spawn(cmdBin, ["/c", "start", '""', `"${winPath}"`], {
        stdio: ["ignore", "ignore", "pipe"],
        detached: true,
        windowsHide: true,
        windowsVerbatimArguments: true,
      });

      proc.stderr?.on("data", (chunk) => {
        stderr += chunk.toString();
      });

      proc.on("error", (err) => {
        logger.error("explorer", `cmd.exe failed for ${winPath}, falling back to PowerShell:`, err);
        runFallback();
      });

      proc.on("close", (code) => {
        if (code !== 0) {
          logger.error(
            "explorer",
            `cmd.exe exited with code ${code} for ${winPath}${stderr.trim() ? `: ${stderr.trim()}` : ""}`,
          );
          runFallback();
        }
      });

      proc.unref();
      return true;
    } catch (err) {
      logger.error("explorer", `Exception opening folder ${winPath}:`, err);
      tryPowerShellOpenFallback(sysRoot, winPath);
      return false;
    }
  }

  const cmd = platform === "darwin" ? "open" : "xdg-open";
  const args = [cleanPath];

  logger.info("explorer", `Opening folder (${platform}): ${cleanPath}`);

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
