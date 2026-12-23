import { existsSync } from "node:fs";
import { join } from "node:path";
import type { StyleDesc } from "@gpuix/react";
import { FolderOpen } from "@/icon";
import { openFolderInExplorer } from "@/lib/explorer/open";
import { useTranslation } from "@/lib/lang";
import { logger } from "@/lib/logger";
import { invalidateGameStatusCache, useGameStatus } from "@/lib/utils/game-status";
import { Button, Row, Tooltip, theme, useToast } from "@/ui";

interface OpenGameFolderButtonProps {
  gameDir?: string;
  disabled?: boolean;
  style?: StyleDesc;
}

export function OpenGameFolderButton({
  gameDir = "",
  disabled = false,
  style,
}: OpenGameFolderButtonProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { gameExists, isValidating } = useGameStatus(gameDir);

  const cleanDir = gameDir.trim();
  const isDisabled = disabled || !cleanDir || isValidating || !gameExists;

  const handleOpen = () => {
    if (!cleanDir) {
      logger.warn("explorer", "Open folder clicked with empty gameDir");
      toast({
        description: t("toasts.gamePathRequiredDesc"),
        type: "warn",
      });
      return;
    }

    if (!existsSync(join(cleanDir, "RiseAndFall.exe"))) {
      logger.warn("explorer", `Open folder blocked: RiseAndFall.exe missing in ${cleanDir}`);
      invalidateGameStatusCache(cleanDir);
      toast({
        description: t("toasts.gameMissingDesc"),
        type: "error",
      });
      return;
    }

    if (!openFolderInExplorer(cleanDir)) {
      toast({
        description: t("errors.TARGET_DIR_INVALID.description"),
        type: "error",
      });
    }
  };

  const getDisabledReason = () => {
    if (!cleanDir) return t("toasts.gamePathRequiredDesc");
    if (isValidating) return t("install.processing");
    if (!gameExists) return t("toasts.gameMissingDesc");
    return "";
  };

  const disabledReason = getDisabledReason();

  return (
    <Tooltip
      content={disabledReason}
      disabled={!isDisabled || !disabledReason}
      side="top"
      style={style?.width !== undefined ? { width: style.width } : undefined}
    >
      <Button
        variant="secondary"
        size="sm"
        disabled={isDisabled}
        onClick={handleOpen}
        style={style}
      >
        <Row gap={6} align="center" justify="center">
          <FolderOpen size={14} color={isDisabled ? theme.colors.mutedFg : theme.colors.fg} />
          {t("buttons.openFolder")}
        </Row>
      </Button>
    </Tooltip>
  );
}
