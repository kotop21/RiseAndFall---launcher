import { useState } from "react";

import { ProfileSwitcher } from "@/components/ProfileSwitcher";
import { Folder, Layers, Wrench } from "@/icon";
import { getActiveProfileMeta, switchActiveProfile, updateProfileInConfig } from "@/lib/config";
import type { LauncherConfig } from "@/lib/config/types";
import { formatErrorToast } from "@/lib/errors";
import { useTranslation } from "@/lib/lang";
import { logger } from "@/lib/logger";
import {
  Badge,
  Button,
  Column,
  Input,
  Label,
  Muted,
  Row,
  theme,
  Tooltip,
  useFileDialog,
  useToast,
} from "@/ui";

import { ProfileDetailsDialog } from "./ProfileDetailsDialog";

export interface GameProfilesProps {
  config: LauncherConfig;
  onChangeConfig: (nextConfig: LauncherConfig) => Promise<void> | void;
  onOpenInstall?: (targetDir?: string) => void;
}

export function GameProfiles({ config, onChangeConfig, onOpenInstall }: GameProfilesProps) {
  const { t } = useTranslation();
  const { pickFolder } = useFileDialog();
  const { toast } = useToast();

  const [isPickingFolder, setIsPickingFolder] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const { activeProfileId, activeSlotIndex, isSlotConfigured } = getActiveProfileMeta(config);
  const activeSlotLabel = t("settings.slotLabel").replace("{n}", String(activeSlotIndex + 1));

  const handleSelectSlot = async (slotId: string) => {
    if (slotId === activeProfileId) return;
    logger.info("profile", `switch (${activeProfileId} -> ${slotId})`);
    try {
      await onChangeConfig(switchActiveProfile(config, slotId));
    } catch (err) {
      logger.error("profile", `switch failed (${activeProfileId} -> ${slotId})`, err);
      toast(formatErrorToast(err, "CONFIG_WRITE_FAILED"));
    }
  };

  const handleSelectGamePath = async () => {
    if (isPickingFolder) return;
    setIsPickingFolder(true);

    try {
      const current = (config.gameDir || "").trim();
      let parentDir =
        current.includes("/") || current.includes("\\")
          ? current.replace(/[\\/][^\\/]+[\\/]?$/, "")
          : undefined;
      if (parentDir && /^[a-zA-Z]:$/.test(parentDir)) {
        parentDir += "\\";
      }

      const selected = await pickFolder({
        title: t("settings.gamePath"),
        defaultPath: parentDir,
        requiredFile: "RiseAndFall.exe",
      });

      if (!selected) return;

      const pickedPath = typeof selected === "object" ? selected.path : selected;
      const isValid = typeof selected === "object" ? selected.isValid : true;

      if (!isValid) {
        toast({
          description: t("toasts.gameMissingDesc"),
          type: "error",
        });
        return;
      }

      if (pickedPath) {
        logger.info("profile", `game path set (${activeProfileId})`);
        await onChangeConfig(updateProfileInConfig(config, activeProfileId, { path: pickedPath }));
      }
    } catch (err) {
      logger.error("profile", `select game path failed (${activeProfileId})`, err);
      toast(formatErrorToast(err, "FS_ACCESS_DENIED"));
    } finally {
      setIsPickingFolder(false);
    }
  };

  return (
    <Column featureId="settings.profiles" gap={16} style={{ width: "100%" }}>
      <Column gap={10} style={{ width: "100%" }}>
        <Row justify="between" align="center" style={{ width: "100%" }}>
          <Row gap={8} align="center">
            <Layers size={14} color={theme.colors.mutedFg} />
            <Label featureId="settings.profiles">{t("settings.buildsTitle")}</Label>
            <Badge variant={isSlotConfigured ? "success" : "secondary"}>{activeSlotLabel}</Badge>
          </Row>

          <ProfileSwitcher
            profiles={config.gameProfiles || []}
            activeProfileId={activeProfileId}
            onSelectProfile={handleSelectSlot}
          />
        </Row>
        <Muted style={{ fontSize: 12 }}>{t("settings.buildsDesc")}</Muted>
      </Column>

      <Column gap={8} style={{ width: "100%" }}>
        <Row justify="between" align="center" style={{ width: "100%" }}>
          <Label>{t("settings.gamePath")}</Label>
        </Row>

        <Row gap={8} align="center" style={{ width: "100%" }}>
          <div style={{ flexGrow: 1, minWidth: 0 }}>
            <Input
              value={config.gameDir || ""}
              onChange={(val) => {
                void onChangeConfig(updateProfileInConfig(config, activeProfileId, { path: val }));
              }}
              placeholder={t("settings.setPathFirst")}
            />
          </div>

          <Button
            featureId="settings.profiles.browse"
            variant="secondary"
            disabled={isPickingFolder}
            onClick={handleSelectGamePath}
          >
            <Row gap={8} align="center">
              <Folder size={14} color={theme.colors.fg} />
              {t("buttons.browse")}
            </Row>
          </Button>

          <Tooltip content={t("settings.profileSettingsTitle")} side="top">
            <Button variant="secondary" size="icon" onClick={() => setDetailsOpen(true)}>
              <Wrench size={15} color={theme.colors.fg} />
            </Button>
          </Tooltip>
        </Row>
      </Column>

      <ProfileDetailsDialog
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        config={config}
        onChangeConfig={onChangeConfig}
        onOpenInstall={onOpenInstall}
      />
    </Column>
  );
}
