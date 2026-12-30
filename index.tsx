import "./scripts/runtime-napi";
import { render } from "@gpuix/react";

import { initConfig } from "@/lib/config";
import { getDevArgs, initDevRuntime } from "@/lib/dev";
import { discordRpc } from "@/lib/discord-rpc";
import { initLogger, logger } from "@/lib/logger";
import { installationManager } from "@/lib/manager/install";
import { launcherTracker } from "@/lib/process/launcher-tracker";
import { setupAdaptiveRenderer } from "@/lib/render/frame-loop";
import { ensureLaunchedByBootstrapper } from "@/lib/updater";
import { getLauncherVersion } from "@/lib/utils/version";

import { App } from "./app/App";
import { ErrorBoundary } from "./components/ErrorBoundary";

initLogger(getLauncherVersion());

async function main() {
  if (!ensureLaunchedByBootstrapper()) {
    return;
  }

  const devArgs = getDevArgs();
  const [{ config, isFirstLaunch }] = await Promise.all([initConfig(), initDevRuntime()]);
  discordRpc.init(config.discordRpc);
  launcherTracker.init(config.launcherPlaytimeMinutes || 0);

  const windowOptions = {
    title: `Raf-Launcher v${getLauncherVersion()}`,
    width: 750,
    height: 620,
    minWidth: 750,
    minHeight: 620,
    lowSpecMode: Boolean(config.lowPerformanceMode || (devArgs.isDev && devArgs.lowSpec)),
  };

  const { renderer, startLoop } = setupAdaptiveRenderer(windowOptions);

  render(
    <ErrorBoundary>
      <App initialConfig={config} isFirstLaunch={isFirstLaunch} />
    </ErrorBoundary>,
    {
      renderer,
      ...windowOptions,
      debugFrameOverlay: devArgs.isDev && devArgs.devMenu ? "minimal" : undefined,
    },
  );

  startLoop({
    onTerminated: () => {
      installationManager.abort();
      process.exit(0);
    },
  });
}

main().catch((err) => {
  logger.error("fatal", "startup error", err);
});
