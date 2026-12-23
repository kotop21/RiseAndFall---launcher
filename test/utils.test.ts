import { describe, expect, it } from "bun:test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeWindowsFolderPath } from "@/lib/explorer/open";
import { hasRiseAndFallExe } from "@/lib/utils/game-files";
import { isLinux, isMac, isWindows } from "@/lib/utils/os";
import { getLauncherVersion } from "@/lib/utils/version";

describe("Utils: Game Files Validation", () => {
  it("detects RiseAndFall.exe when present in target directory", async () => {
    const testDir = join(tmpdir(), `raf-game-test-${Date.now()}`);
    await mkdir(testDir, { recursive: true });

    expect(await hasRiseAndFallExe(testDir)).toBe(false);

    const exePath = join(testDir, "RiseAndFall.exe");
    await writeFile(exePath, "DUMMY_EXE");

    expect(await hasRiseAndFallExe(testDir)).toBe(true);
    await rm(testDir, { recursive: true, force: true });
  });

  it("handles null, empty, or whitespace paths gracefully", async () => {
    expect(await hasRiseAndFallExe(null)).toBe(false);
    expect(await hasRiseAndFallExe("")).toBe(false);
    expect(await hasRiseAndFallExe("   ")).toBe(false);
    expect(await hasRiseAndFallExe(undefined)).toBe(false);
  });
});

describe("Utils: Launcher Version & OS Info", () => {
  it("returns non-empty version string", () => {
    const ver = getLauncherVersion();
    expect(typeof ver).toBe("string");
    expect(ver.length).toBeGreaterThan(0);
    expect(/^\d+\.\d+\.\d+/.test(ver)).toBe(true);
  });

  it("detects OS platform correctly", () => {
    const win = isWindows();
    const mac = isMac();
    const linux = isLinux();

    expect(typeof win).toBe("boolean");
    expect(typeof mac).toBe("boolean");
    expect(typeof linux).toBe("boolean");

    if (process.platform === "win32") {
      expect(win).toBe(true);
      expect(mac).toBe(false);
    } else if (process.platform === "darwin") {
      expect(mac).toBe(true);
      expect(win).toBe(false);
    } else if (process.platform === "linux") {
      expect(linux).toBe(true);
      expect(win).toBe(false);
    }
  });
});

describe("Utils: Windows Explorer Path Normalization", () => {
  it("normalizes forward slashes, mixed slashes, drive roots, and UNC paths", () => {
    expect(normalizeWindowsFolderPath("C:/Games/RaF/")).toBe("C:\\Games\\RaF");
    expect(normalizeWindowsFolderPath("C:\\Games/RaF\\")).toBe("C:\\Games\\RaF");
    expect(normalizeWindowsFolderPath("C:/")).toBe("C:\\");
    expect(normalizeWindowsFolderPath("C:\\")).toBe("C:\\");
    expect(normalizeWindowsFolderPath("//server/share/")).toBe("\\\\server\\share");
    expect(normalizeWindowsFolderPath("   ")).toBe("");
  });
});
