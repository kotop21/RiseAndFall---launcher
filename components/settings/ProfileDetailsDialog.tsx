import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Folder, FolderOpen, RotateCcw, Trash2 } from "@/icon";
import { getActiveProfileMeta, updateProfileInConfig } from "@/lib/config";
import type { LauncherConfig } from "@/lib/config/types";
import { formatErrorToast } from "@/lib/errors";
import { openFolderInExplorer } from "@/lib/explorer/open";
import { useTranslation } from "@/lib/lang";
import { logger } from "@/lib/logger";
import { uninstallGameProfile } from "@/lib/manager/uninstall";
import { useGameStatus } from "@/lib/utils/game-status";
import {
  Badge,
  Button,
  Column,
  Dialog,
  DialogBody,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Muted,
  Row,
  Tooltip,
  theme,
  useFileDialog,
  useToast,
} from "@/ui";

export interface ProfileDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: LauncherConfig;
  onChangeConfig: (nextConfig: LauncherConfig) => Promise<void> | void;
  onOpenInstall?: (targetDir?: string) => void;
}

export function ProfileDetailsDialog({
  open,
  onOpenChange,
  config,
  onChangeConfig,
  onOpenInstall,
}: ProfileDetailsDialogProps) {
  const { t } = useTranslation();
  const { pickFolder } = useFileDialog();
  const { toast } = useToast();

  const { activeProfileId, activeSlotIndex, activeProfile } = getActiveProfileMeta(config);
  const savedPath = activeProfile?.path || config.gameDir || "";
  const savedArg = activeProfile?.gameArg || config.gameArg || "";

  const [draftPath, setDraftPath] = useState(savedPath);
  const [draftArg, setDraftArg] = useState(savedArg);
  const [isPickingFolder, setIsPickingFolder] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (open) {
      setDraftPath(savedPath);
      setDraftArg(savedArg);
    }
  }, [open, savedPath, savedArg]);

  const clearCountdown = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setCountdown(null);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const hasChanges = draftPath !== savedPath || draftArg !== savedArg;
  const activeSlotLabel = t("settings.slotLabel").replace("{n}", String(activeSlotIndex + 1));
  const isSlotConfigured = Boolean(draftPath.trim());
  const { gameExists, isValidating } = useGameStatus(draftPath);
  const isSlotActionDisabled = !isSlotConfigured || isValidating || !gameExists || isDeleting;
  const isOpenFolderDisabled = !isSlotConfigured || isValidating || !gameExists;

  const getSlotActionDisabledReason = () => {
    if (isDeleting) return t("buttons.deleting");
    if (!isSlotConfigured) return t("toasts.dgvPathRequiredDesc");
    if (isValidating) return t("install.processing");
    if (!gameExists) return t("toasts.gameMissingDesc");
    return "";
  };
  const slotDisabledReason = getSlotActionDisabledReason();

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      if (isDeleting || isSaving) return;
      if (hasChanges) {
        toast({
          description: t("toasts.unsavedDesc"),
          type: "warn",
        });
        return;
      }
    }
    onOpenChange(nextOpen);
  };

  const handleSelectGamePath = async () => {
    if (isPickingFolder) return;
    setIsPickingFolder(true);

    try {
      const current = draftPath.trim();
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
        setDraftPath(pickedPath);
      }
    } catch (err) {
      toast(formatErrorToast(err, "FS_ACCESS_DENIED"));
    } finally {
      setIsPickingFolder(false);
    }
  };

  const handleOpenFolder = () => {
    const cleanDir = draftPath.trim();
    if (!cleanDir) {
      toast({
        description: t("toasts.dgvPathRequiredDesc"),
        type: "warn",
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

  const handleReset = () => {
    setDraftPath(savedPath);
    setDraftArg(savedArg);
  };

  const handleSave = async (): Promise<boolean> => {
    if (isSaving || isDeleting) return false;
    setIsSaving(true);
    logger.info("settings", `save profile details (${activeProfileId})`);
    try {
      const nextConfig = updateProfileInConfig(config, activeProfileId, {
        path: draftPath,
        gameArg: draftArg,
      });
      await onChangeConfig(nextConfig);
      toast({
        description: t("toasts.settingsSavedDesc"),
        type: "success",
        duration: 2500,
      });
      onOpenChange(false);
      return true;
    } catch (err) {
      logger.error("settings", `save profile details failed (${activeProfileId})`, err);
      toast(formatErrorToast(err, "CONFIG_WRITE_FAILED"));
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleReinstall = async () => {
    if (isSlotActionDisabled) return;
    if (hasChanges) {
      const saved = await handleSave();
      if (!saved) return;
    } else {
      onOpenChange(false);
    }
    onOpenInstall?.(draftPath);
  };

  const handleOpenDeleteDialog = () => {
    clearCountdown();
    setDeleteDialogOpen(true);
  };

  const handleCloseDeleteDialog = (nextOpen: boolean) => {
    if (isDeleting) return;
    if (!nextOpen) {
      clearCountdown();
      setDeleteDialogOpen(false);
    }
  };

  const handleDeleteConfirmClick = async () => {
    if (isDeleting) return;

    if (countdown === null) {
      setCountdown(3);
      timerRef.current = setInterval(() => {
        setCountdown((prev) => {
          if (prev === null || prev <= 1) {
            if (timerRef.current) {
              clearInterval(timerRef.current);
              timerRef.current = null;
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return;
    }

    if (countdown === 0) {
      setIsDeleting(true);
      try {
        const baseConfig = updateProfileInConfig(config, activeProfileId, {
          path: draftPath,
          gameArg: draftArg,
        });
        const res = await uninstallGameProfile(activeProfileId, baseConfig);
        if (!res.success) {
          if (res.error === "CLEAN_FAILED") {
            toast({
              description: t("toasts.filesLockedDesc"),
              type: "error",
            });
          } else {
            toast({
              description: t("errors.UNKNOWN_ERROR.description"),
              type: "error",
            });
          }
          setIsDeleting(false);
          clearCountdown();
          return;
        }

        if (res.nextConfig) {
          await onChangeConfig(res.nextConfig);
        }

        toast({
          description: t("toasts.gameDeletedDesc"),
          type: "success",
        });

        setDeleteDialogOpen(false);
        clearCountdown();
        onOpenChange(false);
      } catch (err) {
        toast(formatErrorToast(err, "UNKNOWN_ERROR"));
      } finally {
        setIsDeleting(false);
      }
    }
  };

  const getDeleteButtonText = () => {
    if (isDeleting) return t("buttons.deleting");
    if (countdown !== null && countdown > 0) {
      return t("buttons.deleteCountdown").replace("{n}", String(countdown));
    }
    return t("buttons.delete");
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={handleDialogOpenChange}
        width={540}
        minWidth={380}
        maxWidth={640}
      >
        <DialogHeader>
          <Row gap={8} align="center" style={{ flexGrow: 1, minWidth: 0, flexWrap: "wrap" }}>
            <DialogTitle>{t("settings.profileSettingsTitle")}</DialogTitle>
            <Badge variant={isSlotConfigured ? "success" : "secondary"}>{activeSlotLabel}</Badge>
          </Row>
          {!isDeleting && !isSaving && <DialogClose />}
        </DialogHeader>

        <DialogDescription>
          {t("settings.profileSettingsDesc").replace("{profile}", activeSlotLabel)}
        </DialogDescription>

        <DialogBody>
          <Column gap={14} style={{ width: "100%" }}>
            <Column gap={6} style={{ width: "100%" }}>
              <Label>{t("settings.gamePath")}</Label>
              <Row gap={8} align="center" style={{ width: "100%" }}>
                <div style={{ flexGrow: 1, minWidth: 0 }}>
                  <Input
                    value={draftPath}
                    onChange={setDraftPath}
                    placeholder={t("settings.setPathFirst")}
                  />
                </div>
                <Button
                  variant="secondary"
                  disabled={isPickingFolder || isSaving || isDeleting}
                  onClick={handleSelectGamePath}
                >
                  <Row gap={8} align="center">
                    <Folder size={14} color={theme.colors.fg} />
                    {t("buttons.browse")}
                  </Row>
                </Button>
              </Row>
            </Column>

            <Column gap={6} style={{ width: "100%" }}>
              <Label>{t("settings.launchArgs")}</Label>
              <Input
                value={draftArg}
                onChange={setDraftArg}
                placeholder='-datapath "Data\\" -redistpath "Redist\\"'
              />
              <Muted>
                {t("settings.launchArgsProfileHint").replace("{profile}", activeSlotLabel)}
              </Muted>
            </Column>

            <Row gap={8} align="center" style={{ width: "100%", flexWrap: "wrap", paddingTop: 4 }}>
              <Tooltip content={slotDisabledReason} disabled={!isOpenFolderDisabled} side="top">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isOpenFolderDisabled}
                  onClick={handleOpenFolder}
                >
                  <Row gap={6} align="center">
                    <FolderOpen
                      size={14}
                      color={isOpenFolderDisabled ? theme.colors.mutedFg : theme.colors.fg}
                    />
                    {t("buttons.openFolder")}
                  </Row>
                </Button>
              </Tooltip>

              <Tooltip content={slotDisabledReason} disabled={!isSlotActionDisabled} side="top">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSlotActionDisabled}
                  onClick={handleReinstall}
                >
                  <Row gap={6} align="center">
                    <RotateCcw
                      size={14}
                      color={isSlotActionDisabled ? theme.colors.mutedFg : theme.colors.fg}
                    />
                    {t("buttons.reinstall")}
                  </Row>
                </Button>
              </Tooltip>

              <Tooltip content={slotDisabledReason} disabled={!isSlotActionDisabled} side="top">
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={isSlotActionDisabled}
                  onClick={handleOpenDeleteDialog}
                >
                  <Row gap={6} align="center">
                    <Trash2
                      size={14}
                      color={
                        isSlotActionDisabled ? theme.colors.mutedFg : theme.colors.destructiveFg
                      }
                    />
                    {t("buttons.deleteGame")}
                  </Row>
                </Button>
              </Tooltip>
            </Row>
          </Column>
        </DialogBody>

        <DialogFooter>
          <Button
            variant="secondary"
            size="sm"
            disabled={!hasChanges || isSaving || isDeleting}
            onClick={handleReset}
          >
            <Row gap={6} align="center">
              <RotateCcw
                size={14}
                color={
                  !hasChanges || isSaving || isDeleting ? theme.colors.mutedFg : theme.colors.fg
                }
              />
              {t("buttons.revert")}
            </Row>
          </Button>

          <Button
            variant="default"
            size="sm"
            disabled={!hasChanges || isSaving || isDeleting}
            onClick={handleSave}
          >
            <Row gap={6} align="center">
              <Check
                size={14}
                color={
                  !hasChanges || isSaving || isDeleting
                    ? theme.colors.mutedFg
                    : theme.colors.primaryFg
                }
              />
              {t("buttons.save")}
            </Row>
          </Button>
        </DialogFooter>
      </Dialog>

      <Dialog
        open={deleteDialogOpen}
        onOpenChange={handleCloseDeleteDialog}
        width={480}
        minWidth={360}
        maxWidth={540}
      >
        <DialogHeader>
          <Row gap={8} align="center" style={{ flexGrow: 1, minWidth: 0, flexWrap: "wrap" }}>
            <DialogTitle>{t("settings.deleteDialogTitle")}</DialogTitle>
            <Badge variant="secondary">{activeSlotLabel}</Badge>
          </Row>
          {!isDeleting && <DialogClose />}
        </DialogHeader>

        <DialogDescription>{t("settings.deleteDialogDesc")}</DialogDescription>

        <DialogBody>
          <Column gap={8} style={{ width: "100%" }}>
            <div
              style={{
                paddingTop: 8,
                paddingBottom: 8,
                paddingLeft: 12,
                paddingRight: 12,
                backgroundColor: theme.colors.card,
                borderRadius: theme.radius.sm,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Muted style={{ fontSize: 13, color: theme.colors.fg }}>{draftPath}</Muted>
            </div>
          </Column>
        </DialogBody>

        <DialogFooter>
          <Button
            variant="secondary"
            size="sm"
            disabled={isDeleting}
            onClick={() => handleCloseDeleteDialog(false)}
          >
            {t("install.cancel")}
          </Button>

          <Button
            variant="destructive"
            size="sm"
            disabled={isDeleting || (countdown !== null && countdown > 0)}
            onClick={handleDeleteConfirmClick}
            style={{ minWidth: 120 }}
          >
            <Row gap={6} align="center">
              <Trash2 size={14} color={theme.colors.destructiveFg} />
              {getDeleteButtonText()}
            </Row>
          </Button>
        </DialogFooter>
      </Dialog>
    </>
  );
}
