import { existsSync } from "node:fs";
import { readdir, rmdir, unlink } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { logger } from "@/lib/logger";
import { hasBackupFile, restoreBackupFile } from "./backups";
import { readLauncherJson, writeLauncherJson } from "./launcher-storage";

export const MODS_MANIFEST_FILE_NAME = "mods.json";

export interface InstalledModRecord {
  hash: string;
  check_file?: string;
  currentHash?: string;
  installedAt: number;
  files: string[];
  backups?: string[];
}

export interface ModsManifest {
  version: string;
  updatedAt: number;
  mods: Record<string, InstalledModRecord>;
}

const DEFAULT_MODS_MANIFEST: ModsManifest = {
  version: "1.0.0",
  updatedAt: 0,
  mods: {},
};

export async function loadModsManifest(gameDir: string): Promise<ModsManifest> {
  const cleanDir = gameDir.trim();
  if (!cleanDir) return { ...DEFAULT_MODS_MANIFEST, mods: {} };

  try {
    const data = await readLauncherJson<Partial<ModsManifest>>(cleanDir, MODS_MANIFEST_FILE_NAME);
    if (!data || typeof data.mods !== "object" || data.mods === null) {
      return {
        version: "1.0.0",
        updatedAt: Date.now(),
        mods: {},
      };
    }

    return {
      version: typeof data.version === "string" ? data.version : "1.0.0",
      updatedAt: typeof data.updatedAt === "number" ? data.updatedAt : Date.now(),
      mods: data.mods as Record<string, InstalledModRecord>,
    };
  } catch (err) {
    logger.error("mods-storage", `Failed loading mods manifest in: ${cleanDir}`, err);
    return { ...DEFAULT_MODS_MANIFEST, mods: {} };
  }
}

export async function saveModsManifest(gameDir: string, manifest: ModsManifest): Promise<boolean> {
  const cleanDir = gameDir.trim();
  if (!cleanDir) return false;

  const data: ModsManifest = {
    version: manifest.version || "1.0.0",
    updatedAt: Date.now(),
    mods: manifest.mods || {},
  };

  return writeLauncherJson(cleanDir, MODS_MANIFEST_FILE_NAME, data);
}

export async function recordInstalledMod(
  gameDir: string,
  modId: string,
  hash: string,
  files: string[],
  check_file?: string,
  backups?: string[],
): Promise<boolean> {
  const cleanDir = gameDir.trim();
  if (!cleanDir || !modId) return false;

  try {
    const manifest = await loadModsManifest(cleanDir);
    const cleanFiles = Array.from(new Set(files.map((f) => f.replace(/\\/g, "/")))).sort();
    const cleanBackups = backups
      ? Array.from(new Set(backups.map((f) => f.replace(/\\/g, "/")))).sort()
      : [];

    manifest.mods[modId] = {
      hash: hash.toLowerCase().trim(),
      check_file: check_file ? check_file.trim().replace(/\\/g, "/") : undefined,
      installedAt: Date.now(),
      files: cleanFiles,
      ...(cleanBackups.length > 0 ? { backups: cleanBackups } : {}),
    };

    return await saveModsManifest(cleanDir, manifest);
  } catch (err) {
    logger.error("mods-storage", `Failed recording mod ${modId} in: ${cleanDir}`, err);
    return false;
  }
}

export interface ModFileConflict {
  modId: string;
  files: string[];
}

function normalizeModFilePath(filePath: string): string {
  return filePath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
}

function isProtectedModPath(normRelPath: string): boolean {
  const lower = normRelPath.toLowerCase();
  return (
    !lower ||
    lower === ".launcher" ||
    lower.startsWith(".launcher/") ||
    lower === "data/saved games" ||
    lower.startsWith("data/saved games/")
  );
}

/**
 * Finds installed mods (excluding `targetModId`) that own any file overlapping with `candidateFiles`.
 * Comparisons are case-insensitive to stay consistent on Windows filesystems.
 */
export function findConflictingInstalledMods(
  manifest: ModsManifest,
  targetModId: string,
  candidateFiles: string[],
): ModFileConflict[] {
  const candidateMap = new Map<string, string>();
  for (const raw of candidateFiles) {
    const norm = normalizeModFilePath(raw);
    if (isProtectedModPath(norm)) continue;
    const key = norm.toLowerCase();
    if (!candidateMap.has(key)) {
      candidateMap.set(key, norm);
    }
  }

  if (candidateMap.size === 0) return [];

  const conflicts: ModFileConflict[] = [];
  for (const [otherId, otherRecord] of Object.entries(manifest.mods || {})) {
    if (otherId === targetModId || !otherRecord) continue;

    const overlapping: string[] = [];
    const seen = new Set<string>();
    for (const raw of otherRecord.files || []) {
      const norm = normalizeModFilePath(raw);
      if (isProtectedModPath(norm)) continue;
      const key = norm.toLowerCase();
      if (candidateMap.has(key) && !seen.has(key)) {
        seen.add(key);
        overlapping.push(candidateMap.get(key) || norm);
      }
    }

    if (overlapping.length > 0) {
      conflicts.push({
        modId: otherId,
        files: overlapping.sort(),
      });
    }
  }

  return conflicts.sort((a, b) => a.modId.localeCompare(b.modId));
}

export async function removeInstalledMod(
  gameDir: string,
  modId: string,
): Promise<{
  success: boolean;
  removedCount: number;
  restoredCount: number;
  removedConflictModIds: string[];
}> {
  const cleanRoot = resolve(gameDir.trim());
  if (!cleanRoot || !existsSync(cleanRoot)) {
    return { success: false, removedCount: 0, restoredCount: 0, removedConflictModIds: [] };
  }

  try {
    const manifest = await loadModsManifest(cleanRoot);
    const record = manifest.mods[modId];
    if (!record) {
      logger.warn("mods-storage", `No mod record found for ${modId} in: ${cleanRoot}`);
      return { success: true, removedCount: 0, restoredCount: 0, removedConflictModIds: [] };
    }

    const conflicts = findConflictingInstalledMods(manifest, modId, record.files || []);
    const removedConflictModIds = conflicts.map((c) => c.modId);
    const modsToRemove = new Set<string>([modId, ...removedConflictModIds]);

    if (removedConflictModIds.length > 0) {
      logger.warn(
        "mods-storage",
        `Mod ${modId} shares files with [${removedConflictModIds.join(", ")}]; removing all conflicting mods`,
      );
    }

    const remainingModsFiles = new Set<string>();
    for (const [otherId, otherRecord] of Object.entries(manifest.mods)) {
      if (modsToRemove.has(otherId) || !otherRecord) continue;
      for (const f of otherRecord.files || []) {
        remainingModsFiles.add(normalizeModFilePath(f).toLowerCase());
      }
      for (const b of otherRecord.backups || []) {
        remainingModsFiles.add(normalizeModFilePath(b).toLowerCase());
      }
    }

    const backupSet = new Set<string>();
    const filesToProcess = new Map<string, string>();
    for (const idToRemove of modsToRemove) {
      const rec = manifest.mods[idToRemove];
      if (!rec) continue;
      for (const f of rec.files || []) {
        const norm = normalizeModFilePath(f);
        if (!norm) continue;
        const key = norm.toLowerCase();
        if (!filesToProcess.has(key)) {
          filesToProcess.set(key, norm);
        }
      }
      for (const b of rec.backups || []) {
        const norm = normalizeModFilePath(b);
        if (norm) backupSet.add(norm.toLowerCase());
      }
    }

    logger.info(
      "mods-storage",
      `Removing ${filesToProcess.size} files for mod(s): ${Array.from(modsToRemove).join(", ")}...`,
    );

    let removedCount = 0;
    let restoredCount = 0;
    const touchedDirs = new Set<string>();

    for (const [key, norm] of filesToProcess.entries()) {
      if (isProtectedModPath(norm)) {
        continue;
      }

      if (remainingModsFiles.has(key)) {
        logger.info("mods-storage", `Skipping shared file ${norm} (still used by another mod)`);
        continue;
      }

      const fullPath = resolve(join(cleanRoot, norm));
      if (!fullPath.startsWith(cleanRoot + sep) && fullPath !== cleanRoot) {
        logger.warn("mods-storage", `Skipping suspicious path: ${norm}`);
        continue;
      }

      if (backupSet.has(key) || hasBackupFile(cleanRoot, norm)) {
        const restored = await restoreBackupFile(cleanRoot, norm, { removeBackup: true });
        if (restored) {
          restoredCount++;
        } else {
          logger.warn(
            "mods-storage",
            `Keeping file ${norm} because its original backup could not be restored`,
          );
        }
        continue;
      }

      try {
        if (existsSync(fullPath)) {
          await unlink(fullPath);
          removedCount++;
        }
      } catch (err) {
        logger.warn("mods-storage", `Failed deleting file ${fullPath}:`, err);
      }

      let parent = dirname(fullPath);
      while (parent.startsWith(cleanRoot + sep) && parent !== cleanRoot) {
        touchedDirs.add(parent);
        parent = dirname(parent);
      }
    }

    // Prune empty parent directories bottom-up
    const sortedDirs = Array.from(touchedDirs).sort((a, b) => b.length - a.length);
    for (const dir of sortedDirs) {
      try {
        if (existsSync(dir)) {
          const remaining = await readdir(dir);
          if (remaining.length === 0) {
            await rmdir(dir);
          }
        }
      } catch {}
    }

    for (const idToRemove of modsToRemove) {
      delete manifest.mods[idToRemove];
    }
    await saveModsManifest(cleanRoot, manifest);

    logger.info(
      "mods-storage",
      `Successfully uninstalled mod(s) [${Array.from(modsToRemove).join(", ")}] (${removedCount} removed, ${restoredCount} restored)`,
    );
    return { success: true, removedCount, restoredCount, removedConflictModIds };
  } catch (err) {
    logger.error("mods-storage", `Failed uninstalling mod ${modId}:`, err);
    return { success: false, removedCount: 0, restoredCount: 0, removedConflictModIds: [] };
  }
}
