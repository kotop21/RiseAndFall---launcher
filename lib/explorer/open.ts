import { existsSync } from "node:fs";
import { resolve } from "node:path";
import open from "open";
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

  const targetPath =
    process.platform === "win32"
      ? normalizeWindowsFolderPath(resolve(cleanPath))
      : resolve(cleanPath);

  logger.info("explorer", `Opening folder (${process.platform}): ${targetPath}`);

  open(targetPath)
    .then((child) => {
      child.on("error", (err) => {
        logger.error("explorer", `Process error opening folder ${targetPath}:`, err);
      });
    })
    .catch((err) => {
      logger.error("explorer", `Failed to open folder ${targetPath}:`, err);
    });

  return true;
}
