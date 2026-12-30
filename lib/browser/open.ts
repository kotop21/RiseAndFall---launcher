import open from "open";

import { logger } from "@/lib/logger";

export function openBrowser(url: string): boolean {
  const cleanUrl = url?.trim();
  if (!cleanUrl) return false;

  logger.info("browser", `Opening url: ${cleanUrl}`);

  open(cleanUrl)
    .then((child) => {
      child.on("error", (err) => {
        logger.error("browser", `Process error opening url ${cleanUrl}:`, err);
      });
    })
    .catch((err) => {
      logger.error("browser", `Failed to open url ${cleanUrl}:`, err);
    });

  return true;
}
