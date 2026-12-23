import type { GameBuildProfile, LauncherConfig } from "./types";

export interface ActiveProfileMeta {
  activeProfileId: string;
  activeSlotIndex: number;
  activeProfile: GameBuildProfile | undefined;
  isSlotConfigured: boolean;
}

export function getActiveProfileMeta(config: LauncherConfig): ActiveProfileMeta {
  const profiles = config.gameProfiles?.length ? config.gameProfiles : [];
  const activeProfileId = config.activeProfileId || "slot-1";
  const activeSlotIndex = Math.max(
    0,
    profiles.findIndex((p) => p.id === activeProfileId),
  );
  const activeProfile = profiles[activeSlotIndex];
  const isSlotConfigured = Boolean(activeProfile?.path?.trim());

  return {
    activeProfileId,
    activeSlotIndex,
    activeProfile,
    isSlotConfigured,
  };
}

export function switchActiveProfile(config: LauncherConfig, slotId: string): LauncherConfig {
  const target = config.gameProfiles?.find((p) => p.id === slotId);
  return {
    ...config,
    activeProfileId: slotId,
    gameDir: target?.path || "",
    gameArg: target?.gameArg || config.gameArg,
  };
}

export function updateProfileInConfig(
  config: LauncherConfig,
  profileId: string,
  patch: { path?: string; gameArg?: string },
): LauncherConfig {
  const profiles = config.gameProfiles?.length ? config.gameProfiles : [];
  const updatedProfiles = profiles.map((p) =>
    p.id === profileId
      ? {
          ...p,
          ...(patch.path !== undefined ? { path: patch.path } : {}),
          ...(patch.gameArg !== undefined ? { gameArg: patch.gameArg } : {}),
        }
      : p,
  );

  const isActive = profileId === (config.activeProfileId || "slot-1");
  return {
    ...config,
    gameProfiles: updatedProfiles,
    ...(isActive && patch.path !== undefined ? { gameDir: patch.path } : {}),
    ...(isActive && patch.gameArg !== undefined ? { gameArg: patch.gameArg } : {}),
  };
}
