import { useEffect, useRef, useState } from "react";

import { NavigationRoot, SegmentedNav } from "@/components/ui/elements/navigation";
import { isLowSpecMode, safeMotion as motion } from "@/components/ui/motion-compat";
import { AlertTriangle, CheckCircle, Download, Folder, RefreshCw } from "@/icon";
import { getInstallLanguages } from "@/lib/api";
import { formatErrorToast } from "@/lib/errors";
import { getLanguageDisplayLabel, useTranslation } from "@/lib/lang";
import { logger } from "@/lib/logger";
import {
  ensureInstallDir,
  formatInstallStatusMessage,
  GAME_INSTALL_DIR_NAME,
  hasInstallManifestSync,
  useInstallation,
} from "@/lib/manager/install";
import { isWindows } from "@/lib/utils/os";
import {
  Button,
  Column,
  Input,
  Label,
  Muted,
  P,
  Progress,
  Row,
  Separator,
  theme,
  useFileDialog,
  useToast,
} from "@/ui";

interface GameInstallerProps {
  defaultInstallPath?: string;
  isReinstall?: boolean;
  onInstalled?: (installedPath: string) => void;
  onCancel?: () => void;
}

export function GameInstaller({
  defaultInstallPath = "",
  isReinstall: isReinstallProp = false,
  onInstalled,
  onCancel,
}: GameInstallerProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { pickFolder } = useFileDialog();
  const installation = useInstallation();

  const isInstalling = installation.isInstalling;
  const isReinstall = isInstalling ? installation.isReinstall : isReinstallProp;

  const getInitialPath = () => {
    if (installation.targetDir) return ensureInstallDir(installation.targetDir);
    if (defaultInstallPath) return ensureInstallDir(defaultInstallPath);
    if (!isReinstall) {
      return isWindows() ? `C:\\Games\\${GAME_INSTALL_DIR_NAME}` : GAME_INSTALL_DIR_NAME;
    }
    return "";
  };

  const [localInstallPath, setLocalInstallPath] = useState(getInitialPath);
  const [localLang, setLocalLang] = useState<string>("en");
  const [availableLanguages, setAvailableLanguages] = useState<string[]>(["en", "ru"]);
  const [confirmReinstall, setConfirmReinstall] = useState(false);
  const [confirmAbort, setConfirmAbort] = useState(false);
  const [isPickingFolder, setIsPickingFolder] = useState(false);

  const resetConfirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetAbortTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getOrFetchManifest = installation.getOrFetchManifest;
  const clearCachedManifest = installation.clearCachedManifest;

  useEffect(() => {
    let isMounted = true;
    getOrFetchManifest()
      .then((manifest) => {
        if (!isMounted) return;
        try {
          const langs = getInstallLanguages(manifest);
          if (langs.length > 0) {
            setAvailableLanguages(langs);
            const firstLang = langs[0];
            setLocalLang((prev) => (firstLang && !langs.includes(prev) ? firstLang : prev));
          }
        } catch (err) {
          logger.warn("installer", "Failed resolving install languages from manifest:", err);
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        logger.warn("installer", "Failed fetching manifest for dynamic install languages:", err);
      });

    return () => {
      isMounted = false;
      clearCachedManifest();
    };
  }, [getOrFetchManifest, clearCachedManifest]);

  const langNavItems = availableLanguages.map((code) => ({
    id: code,
    label: getLanguageDisplayLabel(code),
  }));

  const status = installation.status;
  const shouldAnimateRevealRef = useRef(status === "idle");

  const installPath =
    isInstalling || (status === "completed" && installation.targetDir)
      ? installation.targetDir
      : localInstallPath;

  const hasManifest =
    isReinstall && installPath.trim() ? hasInstallManifestSync(installPath) : false;

  const selectedLang =
    isInstalling || (status === "completed" && installation.lang) ? installation.lang : localLang;

  const statusMessage = formatInstallStatusMessage(installation, t);

  const setInstallPath = (path: string) => {
    if (!isInstalling) setLocalInstallPath(path);
  };

  const setSelectedLang = (val: string) => {
    if (!isInstalling) setLocalLang(val);
  };

  useEffect(() => {
    return () => {
      if (resetConfirmTimer.current) clearTimeout(resetConfirmTimer.current);
      if (resetAbortTimer.current) clearTimeout(resetAbortTimer.current);
    };
  }, []);

  const handleBrowseFolder = async () => {
    if (isPickingFolder || isInstalling) return;
    setIsPickingFolder(true);

    try {
      const current = installPath.trim();
      let parentDir =
        current.includes("/") || current.includes("\\")
          ? current.replace(/[\\/][^\\/]+[\\/]?$/, "")
          : undefined;
      if (parentDir && /^[a-zA-Z]:$/.test(parentDir)) {
        parentDir += "\\";
      }

      const selected = await pickFolder({
        title: t("install.installDir"),
        defaultPath: parentDir,
      });

      if (!selected) return;

      const pickedPath =
        typeof selected === "object" ? (selected as { path: string }).path : selected;
      if (pickedPath) setInstallPath(ensureInstallDir(pickedPath));
    } catch (err) {
      toast(formatErrorToast(err, "FS_ACCESS_DENIED"));
    } finally {
      setIsPickingFolder(false);
    }
  };

  const triggerInstallation = async () => {
    const rawTarget = installPath.trim();
    if (!rawTarget) {
      toast({
        description: t("errors.TARGET_DIR_REQUIRED.description"),
        type: "warn",
      });
      return;
    }

    const target = ensureInstallDir(rawTarget);
    setInstallPath(target);
    setConfirmAbort(false);

    const res = await installation.startInstall({
      targetDir: target,
      lang: selectedLang,
      isReinstall,
      onInstalled,
    });

    if (res.success) {
      onInstalled?.(target);
    } else if (res.error && res.error.code !== "INSTALL_CANCELLED") {
      toast(formatErrorToast(res.error, "DOWNLOAD_FAILED"));
    }
  };

  const handleActionClick = () => {
    if (isReinstall) {
      if (!confirmReinstall) {
        setConfirmReinstall(true);
        if (resetConfirmTimer.current) clearTimeout(resetConfirmTimer.current);
        resetConfirmTimer.current = setTimeout(() => setConfirmReinstall(false), 4000);
        return;
      }
      if (resetConfirmTimer.current) clearTimeout(resetConfirmTimer.current);
      setConfirmReinstall(false);
    }
    void triggerInstallation();
  };

  const handleAbort = () => {
    if (!confirmAbort) {
      setConfirmAbort(true);
      if (resetAbortTimer.current) clearTimeout(resetAbortTimer.current);
      resetAbortTimer.current = setTimeout(() => setConfirmAbort(false), 4000);
      return;
    }

    if (resetAbortTimer.current) clearTimeout(resetAbortTimer.current);
    setConfirmAbort(false);
    installation.abort();
  };

  const lowSpec = isLowSpecMode();

  return (
    <Column gap={20} style={{ width: "100%" }}>
      {isReinstall ? (
        <Column
          gap={8}
          style={{
            width: "100%",
            backgroundColor: theme.colors.card,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.md,
            padding: 14,
          }}
        >
          <Label featureId="install.dir">{t("install.installDir")}</Label>
          <P style={{ color: theme.colors.mutedFg, fontSize: 13 }}>{installPath}</P>
          <Row gap={6} align="center">
            {hasManifest ? (
              <CheckCircle size={14} color={theme.colors.successFg} />
            ) : (
              <AlertTriangle size={14} color={theme.colors.mutedFg} />
            )}
            <Muted>
              {hasManifest
                ? t("install.targetWarningWithManifest")
                : t("install.targetWarningNoManifest")}
            </Muted>
          </Row>
        </Column>
      ) : (
        <Column gap={8} style={{ width: "100%" }}>
          <Label featureId="install.dir">{t("install.installDir")}</Label>
          <Row gap={8} align="center" style={{ width: "100%" }}>
            <div style={{ flexGrow: 1 }}>
              <Input
                value={installPath}
                onChange={setInstallPath}
                placeholder={
                  isWindows() ? `C:\\Games\\${GAME_INSTALL_DIR_NAME}` : GAME_INSTALL_DIR_NAME
                }
                disabled={isInstalling}
              />
            </div>
            <Button
              variant="secondary"
              disabled={isInstalling || isPickingFolder}
              onClick={handleBrowseFolder}
            >
              <Row gap={8} align="center">
                <Folder size={14} color={theme.colors.fg} />
                {t("buttons.browse")}
              </Row>
            </Button>
          </Row>
        </Column>
      )}

      <Column gap={0} style={{ width: "100%" }}>
        <Column gap={8} style={{ width: "100%" }}>
          <Row gap={8} align="center">
            <Label featureId="install.lang">{t("install.langPack")}</Label>
          </Row>
          <NavigationRoot
            value={selectedLang}
            onValueChange={(val) => {
              if (!isInstalling) setSelectedLang(val);
            }}
          >
            <SegmentedNav items={langNavItems} itemWidth={115} itemHeight={32} />
          </NavigationRoot>
        </Column>

        {status !== "idle" && (
          <motion.div
            initial={
              lowSpec || !shouldAnimateRevealRef.current
                ? false
                : { height: 0, opacity: 0, top: -6 }
            }
            animate={{ height: 110, opacity: 1, top: 0 }}
            transition={
              lowSpec || !shouldAnimateRevealRef.current
                ? { duration: 0 }
                : { duration: 0.22, ease: "easeOut" }
            }
            style={{
              position: "relative",
              width: "100%",
              overflow: "hidden",
            }}
          >
            <div style={{ width: "100%", paddingTop: 20 }}>
              <Column
                gap={8}
                style={{
                  width: "100%",
                  backgroundColor: theme.colors.muted,
                  borderRadius: theme.radius.md,
                  padding: 12,
                }}
              >
                <Row gap={8} align="center">
                  {status === "completed" && (
                    <CheckCircle size={16} color={theme.colors.successFg} />
                  )}
                  <P style={{ fontWeight: "bold" }}>
                    {status === "completed" ? t("install.ready") : t("install.processing")}
                  </P>
                </Row>
                <Muted>{statusMessage}</Muted>
                <Progress
                  value={status === "completed" ? 100 : (installation.progress?.percent ?? 0)}
                />
              </Column>
            </div>
          </motion.div>
        )}
      </Column>

      <Separator orientation="horizontal" />

      <Row gap={10} justify="between" align="center" style={{ width: "100%" }}>
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {t("install.cancel")}
        </Button>

        {isInstalling ? (
          <Button variant="destructive" size="sm" onClick={handleAbort}>
            {confirmAbort ? t("install.abortConfirm") : t("install.abort")}
          </Button>
        ) : (
          <Button
            variant={confirmReinstall ? "destructive" : "default"}
            size="sm"
            disabled={!installPath.trim()}
            onClick={handleActionClick}
          >
            <Row gap={8} align="center">
              {isReinstall ? (
                <RefreshCw
                  size={14}
                  color={confirmReinstall ? theme.colors.destructiveFg : theme.colors.primaryFg}
                />
              ) : (
                <Download size={14} color={theme.colors.primaryFg} />
              )}
              <P
                style={{
                  color: confirmReinstall ? theme.colors.destructiveFg : theme.colors.primaryFg,
                  fontWeight: "bold",
                }}
              >
                {isReinstall
                  ? confirmReinstall
                    ? hasManifest
                      ? t("install.btnReinstallConfirm")
                      : t("install.btnReinstallConfirmNoManifest")
                    : t("buttons.reinstall")
                  : status === "completed"
                    ? t("buttons.reinstall")
                    : t("install.btnInstall")}
              </P>
            </Row>
          </Button>
        )}
      </Row>
    </Column>
  );
}
