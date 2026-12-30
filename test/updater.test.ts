import { describe, expect, it } from "bun:test";

import en from "@/lang/en.json";
import ru from "@/lang/ru.json";
import ua from "@/lang/ua.json";
import { fetchReleases } from "@/lib/github/releases";
import {
  cleanVersion,
  compareVersions,
  isDifferentVersion,
  isNewerVersion,
} from "@/lib/updater/compare";
import {
  getUpdaterExePath,
  hasBootstrapperHandoff,
  isDevMode,
  resolveDownloadUrl,
  UPDATER_EXE_NAME,
} from "@/lib/updater/updater";

describe("Updater: Version Comparison", () => {
  it("cleans versions properly", () => {
    expect(cleanVersion("v1.2.3")).toBe("1.2.3");
    expect(cleanVersion("V2.0.0-beta")).toBe("2.0.0");
    expect(cleanVersion("  v0.1.11  ")).toBe("0.1.11");
    expect(cleanVersion(null)).toBe("0.0.0");
  });

  it("compares versions correctly", () => {
    expect(compareVersions("0.1.11", "2.0.0")).toBeLessThan(0);
    expect(compareVersions("2.0.1", "2.0.0")).toBeGreaterThan(0);
    expect(compareVersions("v2.0.0", "2.0.0")).toBe(0);
    expect(compareVersions("2.1.0", "2.0.9")).toBeGreaterThan(0);
  });

  it("checks difference and newer status", () => {
    expect(isDifferentVersion("v0.1.11", "2.0.0")).toBe(true);
    expect(isDifferentVersion("v2.0.0", "2.0.0")).toBe(false);
    expect(isNewerVersion("v2.0.1", "2.0.0")).toBe(true);
    expect(isNewerVersion("v0.1.11", "2.0.0")).toBe(false);
  });
});

describe("Updater: Download URL Resolution", () => {
  it("resolves from release.downloadUrl", () => {
    const url = resolveDownloadUrl({
      version: "v2.0.0",
      title: "Test",
      url: "https://github.com",
      downloadUrl: "https://custom.com/download.zip",
    });
    expect(url).toBe("https://custom.com/download.zip");
  });

  it("resolves from release assets picking zip first", () => {
    const url = resolveDownloadUrl({
      version: "v2.0.0",
      title: "Test",
      url: "https://github.com",
      assets: [
        {
          id: 1,
          name: "source.txt",
          size: 10,
          contentType: "text/plain",
          downloadUrl: "https://custom.com/source.txt",
        },
        {
          id: 2,
          name: "RiseAndFall-Launcher.zip",
          size: 100,
          contentType: "application/zip",
          downloadUrl: "https://custom.com/RiseAndFall-Launcher.zip",
        },
      ],
    });
    expect(url).toBe("https://custom.com/RiseAndFall-Launcher.zip");
  });

  it("detects dev mode and bootstrapper handoff correctly in Bun test environment", () => {
    expect(isDevMode()).toBe(true);
    expect(hasBootstrapperHandoff()).toBe(true);
  });

  it("respects RAF_UPDATER_PATH override", () => {
    const prev = process.env.RAF_UPDATER_PATH;
    process.env.RAF_UPDATER_PATH = `/tmp/${UPDATER_EXE_NAME}`;
    try {
      expect(getUpdaterExePath()).toBe(`/tmp/${UPDATER_EXE_NAME}`);
    } finally {
      if (prev === undefined) {
        delete process.env.RAF_UPDATER_PATH;
      } else {
        process.env.RAF_UPDATER_PATH = prev;
      }
    }
  });
});

describe("Updater: GitHub Releases Integration", () => {
  it("fetches releases and extracts assets and downloadUrl", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      Response.json([
        {
          tag_name: "v2.2.0",
          name: "v2.2.0",
          body: "- Release v2.2.0",
          html_url: "https://github.com/example/repo/releases/tag/v2.2.0",
          published_at: "2026-12-23T00:00:00Z",
          assets: [
            {
              id: 1,
              name: "RiseAndFall-Launcher_Portable_v2.2.0.zip",
              size: 1024,
              content_type: "application/zip",
              browser_download_url:
                "https://github.com/example/repo/releases/download/v2.2.0/RiseAndFall-Launcher_Portable_v2.2.0.zip",
            },
          ],
        },
      ])) as unknown as typeof fetch;

    try {
      const releases = await fetchReleases(true);
      expect(releases).toBeDefined();
      expect(releases.length).toBe(1);

      const first = releases[0];
      expect(first).toBeDefined();
      if (first) {
        expect(first.version).toBe("v2.2.0");
        expect(first.url).toBe("https://github.com/example/repo/releases/tag/v2.2.0");
        expect(first.assets?.length).toBe(1);
        expect(first.downloadUrl).toBe(
          "https://github.com/example/repo/releases/download/v2.2.0/RiseAndFall-Launcher_Portable_v2.2.0.zip",
        );
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Updater: i18n Translations Consistency", () => {
  it("has all required buttons and toasts in ru.json", () => {
    expect(ru.buttons.update).toBe("Обновить");
    expect(ru.buttons.updating).toBe("Обновление...");
    expect(ru.buttons.alreadyInstalled).toBe("Уже установлено");
    expect(ru.main.noUpdatesData).toBeDefined();
    expect(ru.toasts.updateAvailableDesc).toBeDefined();
    expect(ru.toasts.updateDownloadingDesc).toBeDefined();
    expect(ru.toasts.updateSuccessDesc).toBeDefined();
    expect(ru.toasts.updateDevSuccessDesc).toBeDefined();
    expect(ru.toasts.updateErrorDesc).toBeDefined();
  });

  it("has all required buttons and toasts in en.json", () => {
    expect(en.buttons.update).toBe("Update");
    expect(en.buttons.updating).toBe("Updating...");
    expect(en.buttons.alreadyInstalled).toBe("Already installed");
    expect(en.main.noUpdatesData).toBeDefined();
    expect(en.toasts.updateAvailableDesc).toBeDefined();
    expect(en.toasts.updateDownloadingDesc).toBeDefined();
    expect(en.toasts.updateSuccessDesc).toBeDefined();
    expect(en.toasts.updateDevSuccessDesc).toBeDefined();
    expect(en.toasts.updateErrorDesc).toBeDefined();
  });

  it("has all required buttons and toasts in ua.json", () => {
    expect(ua.buttons.update).toBe("Оновити");
    expect(ua.buttons.updating).toBe("Оновлення...");
    expect(ua.buttons.alreadyInstalled).toBe("Вже встановлено");
    expect(ua.main.noUpdatesData).toBeDefined();
    expect(ua.toasts.updateAvailableDesc).toBeDefined();
    expect(ua.toasts.updateDownloadingDesc).toBeDefined();
    expect(ua.toasts.updateSuccessDesc).toBeDefined();
    expect(ua.toasts.updateDevSuccessDesc).toBeDefined();
    expect(ua.toasts.updateErrorDesc).toBeDefined();
  });
});
