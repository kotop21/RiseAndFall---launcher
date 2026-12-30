import { getDevArgs } from "@/lib/dev";
import { logger } from "@/lib/logger";

import { MOCK_RELEASES } from "./mock";
import type { ReleaseAsset, ReleaseItem } from "./types";

const RELEASES_API_URL = "https://api.github.com/repos/kotop21/RiseAndFall---launcher/releases";

interface GitHubReleaseAssetRaw {
  id: number;
  name: string;
  size: number;
  content_type: string;
  browser_download_url: string;
}

interface GitHubReleaseRaw {
  tag_name: string;
  name: string | null;
  body: string | null;
  html_url: string;
  published_at: string;
  zipball_url?: string;
  assets?: GitHubReleaseAssetRaw[];
}

let cachedReleases: ReleaseItem[] | null = null;
let inFlightRequest: Promise<ReleaseItem[]> | null = null;

function formatReleaseTitle(
  rawTitle: string | null | undefined,
  body: string | null | undefined,
  version: string,
): string | null {
  const cleanTitle = rawTitle?.trim();
  if (cleanTitle && cleanTitle !== version) {
    return cleanTitle;
  }

  if (!body) return null;

  const inlineText = body
    .split(/\r?\n+/)
    .map((line) =>
      line
        .replace(/^[\s*\-•#\d.]+/g, "")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .trim(),
    )
    .filter(Boolean)
    .join(" • ");

  if (!inlineText) return null;

  const limit = 48;
  return inlineText.length > limit
    ? `${inlineText.slice(0, limit).trimEnd()}... [more]`
    : inlineText;
}

export async function fetchReleases(forceRefresh = false): Promise<ReleaseItem[]> {
  if (!forceRefresh && cachedReleases) return cachedReleases;
  if (!forceRefresh && inFlightRequest) return inFlightRequest;

  const devArgs = getDevArgs();
  if (devArgs.isDev && devArgs.mockRelease) {
    cachedReleases = MOCK_RELEASES.slice(0, 5);
    return cachedReleases;
  }

  inFlightRequest = (async () => {
    try {
      const res = await fetch(`${RELEASES_API_URL}?per_page=5`, {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "BunGpuix-Launcher",
        },
      });

      if (!res.ok) {
        logger.error("github", `Releases fetch returned HTTP ${res.status}`);
        return [];
      }

      const data = (await res.json()) as GitHubReleaseRaw[];
      if (!Array.isArray(data)) {
        logger.error("github", "Releases response is not an array");
        return [];
      }

      const sorted = [...data].sort(
        (a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime(),
      );

      cachedReleases = sorted.slice(0, 5).map((item) => {
        const assets: ReleaseAsset[] = Array.isArray(item.assets)
          ? item.assets.map((a) => ({
              id: a.id,
              name: a.name,
              size: a.size,
              contentType: a.content_type,
              downloadUrl: a.browser_download_url,
            }))
          : [];

        const zipAsset = assets.find((a) => a.name.toLowerCase().endsWith(".zip"));
        const exeAsset = assets.find((a) => a.name.toLowerCase().endsWith(".exe"));
        const downloadUrl =
          zipAsset?.downloadUrl || exeAsset?.downloadUrl || item.zipball_url || null;

        return {
          version: item.tag_name,
          title: formatReleaseTitle(item.name, item.body, item.tag_name),
          url: item.html_url,
          downloadUrl,
          assets,
        };
      });

      return cachedReleases;
    } catch (err) {
      logger.error("github", "Network or parsing error fetching releases:", err);
      return [];
    } finally {
      inFlightRequest = null;
    }
  })();

  return inFlightRequest;
}

export function getCachedReleases(): ReleaseItem[] | null {
  return cachedReleases;
}
