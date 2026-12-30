import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, rmdir, unlink } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

import { logger } from "@/lib/logger";

import { ensureLauncherDir, getLauncherFilePath, LAUNCHER_DIR_NAME } from "./launcher-storage";

export const BACKUPS_DIR_NAME = "backups";

function normalizeRelPath(relPath: string): string {
  return relPath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
}

function isProtectedPath(normRelPath: string): boolean {
  if (!normRelPath) return true;
  if (normRelPath === LAUNCHER_DIR_NAME || normRelPath.startsWith(`${LAUNCHER_DIR_NAME}/`)) {
    return true;
  }
  if (normRelPath === "Data/Saved Games" || normRelPath.startsWith("Data/Saved Games/")) {
    return true;
  }
  return false;
}

function resolveSafePath(rootDir: string, normRelPath: string): string | null {
  const cleanRoot = resolve(rootDir.trim());
  const fullPath = resolve(join(cleanRoot, normRelPath));
  if (!fullPath.startsWith(cleanRoot + sep) && fullPath !== cleanRoot) {
    return null;
  }
  return fullPath;
}

export function getBackupsDir(gameDir: string): string {
  return getLauncherFilePath(gameDir, BACKUPS_DIR_NAME);
}

export function getBackupFilePath(gameDir: string, relPath: string): string | null {
  const cleanRoot = gameDir.trim();
  const norm = normalizeRelPath(relPath);
  if (!cleanRoot || isProtectedPath(norm)) return null;

  const backupsRoot = getBackupsDir(cleanRoot);
  return resolveSafePath(backupsRoot, norm);
}

export function hasBackupFile(gameDir: string, relPath: string): boolean {
  const backupPath = getBackupFilePath(gameDir, relPath);
  if (!backupPath) return false;
  return existsSync(backupPath);
}

async function pruneEmptyBackupDirs(gameDir: string, startDir: string): Promise<void> {
  const backupsRoot = resolve(getBackupsDir(gameDir));
  let current = resolve(startDir);

  while (current === backupsRoot || current.startsWith(backupsRoot + sep)) {
    try {
      if (!existsSync(current)) break;
      const entries = await readdir(current);
      if (entries.length > 0) break;
      await rmdir(current);
    } catch {
      break;
    }

    if (current === backupsRoot) break;
    current = dirname(current);
  }
}

/**
 * Copies a single game file into `.launcher/backups/<relPath>`, preserving directory structure.
 * By default keeps any existing backup so original game files are never overwritten on updates.
 */
export async function backupGameFile(
  gameDir: string,
  relPath: string,
  options?: { overwrite?: boolean },
): Promise<boolean> {
  const cleanRoot = gameDir.trim();
  const norm = normalizeRelPath(relPath);
  if (!cleanRoot || isProtectedPath(norm)) return false;

  const sourcePath = resolveSafePath(cleanRoot, norm);
  const backupPath = getBackupFilePath(cleanRoot, norm);
  if (!sourcePath || !backupPath) {
    logger.warn("backups", `Skipping unsafe backup path: ${relPath}`);
    return false;
  }

  if (!existsSync(sourcePath)) {
    return false;
  }

  if (!options?.overwrite && existsSync(backupPath)) {
    return true;
  }

  try {
    const launcherOk = await ensureLauncherDir(cleanRoot);
    if (!launcherOk) return false;

    await mkdir(dirname(backupPath), { recursive: true });
    await copyFile(sourcePath, backupPath);
    logger.info("backups", `Backed up original file: ${norm}`);
    return true;
  } catch (err) {
    logger.error("backups", `Failed backing up file ${norm}:`, err);
    return false;
  }
}

/**
 * Backs up every existing file from `relPaths` into `.launcher/backups/`, returning backed-up paths.
 */
export async function backupGameFiles(
  gameDir: string,
  relPaths: string[],
  options?: { overwrite?: boolean },
): Promise<string[]> {
  const backedUp: string[] = [];
  const seen = new Set<string>();

  for (const rawPath of relPaths) {
    const norm = normalizeRelPath(rawPath);
    if (!norm || seen.has(norm) || isProtectedPath(norm)) continue;
    seen.add(norm);

    if (await backupGameFile(gameDir, norm, options)) {
      backedUp.push(norm);
    }
  }

  return backedUp.sort();
}

/**
 * Restores a backed-up file from `.launcher/backups/<relPath>` back to `<gameDir>/<relPath>`.
 * Removes the backup copy and prunes empty backup directories unless `removeBackup` is false.
 */
export async function restoreBackupFile(
  gameDir: string,
  relPath: string,
  options?: { removeBackup?: boolean },
): Promise<boolean> {
  const cleanRoot = gameDir.trim();
  const norm = normalizeRelPath(relPath);
  if (!cleanRoot || isProtectedPath(norm)) return false;

  const targetPath = resolveSafePath(cleanRoot, norm);
  const backupPath = getBackupFilePath(cleanRoot, norm);
  if (!targetPath || !backupPath) {
    logger.warn("backups", `Skipping unsafe restore path: ${relPath}`);
    return false;
  }

  if (!existsSync(backupPath)) {
    logger.warn("backups", `Backup file not found for restore: ${norm}`);
    return false;
  }

  try {
    await mkdir(dirname(targetPath), { recursive: true });
    await copyFile(backupPath, targetPath);

    if (options?.removeBackup !== false) {
      await unlink(backupPath);
      await pruneEmptyBackupDirs(cleanRoot, dirname(backupPath));
    }

    logger.info("backups", `Restored original file from backup: ${norm}`);
    return true;
  } catch (err) {
    logger.error("backups", `Failed restoring backup for ${norm}:`, err);
    return false;
  }
}
