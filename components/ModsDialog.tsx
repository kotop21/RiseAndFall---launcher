import { useEffect, useMemo, useState } from "react";

import { Download, RefreshCw, Trash2 } from "@/icon";
import { fetchManifest, type ManifestPackage } from "@/lib/api";
import { useTranslation } from "@/lib/lang";
import { logger } from "@/lib/logger";
import {
  evaluateModsState,
  formatByteSize,
  installationManager,
  installMod,
  type ModFileConflict,
  type ModInstallStatus,
  resolveModInstallOrder,
  sortModsForDisplay,
  uninstallMod,
} from "@/lib/manager/install";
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
  Muted,
  P,
  Row,
  theme,
  useToast,
} from "@/ui";

export interface ModsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  gameDir?: string;
}

export function ModsDialog({ open, onOpenChange, gameDir = "" }: ModsDialogProps) {
  const { lang, t } = useTranslation();
  const { toast } = useToast();
  const [mods, setMods] = useState<ManifestPackage[]>([]);
  const [requiredModIds, setRequiredModIds] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<Record<string, ModInstallStatus>>({});
  const [loading, setLoading] = useState(false);
  const [activeInstallingId, setActiveInstallingId] = useState<string | null>(null);
  const [installProgressText, setInstallProgressText] = useState<string | null>(null);
  const [pendingDepInstall, setPendingDepInstall] = useState<{
    targetMod: ManifestPackage;
    dependencies: ManifestPackage[];
    queue: ManifestPackage[];
  } | null>(null);
  const [pendingConflict, setPendingConflict] = useState<{
    mod: ManifestPackage;
    conflicts: ModFileConflict[];
    resolve: (proceed: boolean) => void;
  } | null>(null);

  const resolveConflictDecision = (proceed: boolean) => {
    setPendingConflict((current) => {
      if (current) {
        current.resolve(proceed);
      }
      return null;
    });
  };

  useEffect(() => {
    if (!open) {
      setPendingDepInstall(null);
      setPendingConflict((current) => {
        if (current) {
          current.resolve(false);
        }
        return null;
      });
    }
  }, [open]);

  useEffect(() => {
    return () => {
      setPendingConflict((current) => {
        if (current) {
          current.resolve(false);
        }
        return null;
      });
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    let isMounted = true;
    setLoading(true);

    const initMods = async () => {
      try {
        const manifest = await fetchManifest();
        if (!isMounted) return;
        installationManager.setCachedManifest(manifest);

        const state = await evaluateModsState(gameDir, manifest);
        if (!isMounted) return;

        setMods(state.mods);
        setRequiredModIds(state.requiredModIds);
        setStatuses(state.statuses);
      } catch {
        if (!isMounted) return;
        toast({
          description: t("toasts.modsLoadFailedDesc"),
          type: "error",
        });
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    void initMods();

    return () => {
      isMounted = false;
    };
  }, [open, gameDir, toast, t]);

  const runInstallQueue = async (
    cleanDir: string,
    queue: ManifestPackage[],
    targetMod: ManifestPackage,
  ) => {
    let completedAll = true;

    try {
      for (const item of queue) {
        const isUpdate = (statuses[item.id] || "not_installed") === "update_available";
        const actionLabel = isUpdate ? "update" : "install";
        logger.info("mods", `${actionLabel} started (${item.id})`);
        setActiveInstallingId(item.id);
        setInstallProgressText(t("mods.installing"));

        const res = await installMod(cleanDir, item, {
          onProgress: (p) => {
            if (p.percent !== undefined) {
              setInstallProgressText(`${p.percent}%`);
            } else {
              setInstallProgressText(p.message);
            }
          },
          onConflict: (conflicts) =>
            new Promise<boolean>((resolve) => {
              setPendingConflict({ mod: item, conflicts, resolve });
            }),
        });

        if (res.cancelled) {
          completedAll = false;
          break;
        }

        if (res.success) {
          logger.info("mods", `${actionLabel} ok (${item.id})`);
          setStatuses((prev) => ({ ...prev, [item.id]: "installed" }));
        } else {
          completedAll = false;
          const errorDesc = res.error?.description || t("errors.UNKNOWN_ERROR.description");
          logger.error("mods", `${actionLabel} failed (${item.id})`, errorDesc);
          toast({
            description: t("toasts.modInstallErrorDesc").replace("{error}", errorDesc),
            type: "error",
          });
          break;
        }
      }

      if (completedAll) {
        toast({
          description: t("toasts.modInstalledDesc").replace("{name}", targetMod.name),
          type: "success",
        });
      }
    } finally {
      setActiveInstallingId(null);
      setInstallProgressText(null);
    }
  };

  const handleToggleMod = async (mod: ManifestPackage) => {
    const cleanDir = gameDir.trim();
    if (!cleanDir) {
      toast({
        description: t("toasts.modsPathRequiredDesc"),
        type: "warn",
      });
      return;
    }

    const currentStatus = statuses[mod.id] || "not_installed";
    const isRequired = requiredModIds.includes(mod.id);

    if (currentStatus === "installed") {
      if (isRequired) {
        // Required mod cannot be uninstalled
        return;
      }
      logger.info("mods", `uninstall started (${mod.id})`);
      setActiveInstallingId(mod.id);
      setInstallProgressText(t("mods.uninstalling"));
      try {
        const res = await uninstallMod(cleanDir, mod.id);
        if (res.success) {
          const conflictIds = res.removedConflictModIds || [];
          logger.info("mods", `uninstall ok (${mod.id})`);
          setStatuses((prev) => {
            const next = { ...prev, [mod.id]: "not_installed" as const };
            for (const cid of conflictIds) {
              next[cid] = "not_installed";
            }
            return next;
          });

          if (conflictIds.length > 0) {
            const namesById = new Map(mods.map((m) => [m.id, m.name]));
            const conflictNames = conflictIds.map((id) => namesById.get(id) || id).join(", ");
            toast({
              description: t("toasts.modConflictRemovedDesc")
                .replace("{name}", mod.name)
                .replace("{conflicts}", conflictNames),
              type: "warn",
              duration: 5000,
            });
          } else {
            toast({
              description: t("toasts.modDisabledDesc").replace("{name}", mod.name),
              type: "info",
            });
          }
        } else {
          const errorDesc = res.error?.description || t("errors.FS_ACCESS_DENIED.description");
          logger.error("mods", `uninstall failed (${mod.id})`, errorDesc);
          toast({
            description: t("toasts.modUninstallErrorDesc").replace("{error}", errorDesc),
            type: "error",
          });
        }
      } finally {
        setActiveInstallingId(null);
        setInstallProgressText(null);
      }
      return;
    }

    const resolved = resolveModInstallOrder(mod, mods, statuses);
    if (resolved.missingDependencyIds.length > 0) {
      logger.warn(
        "mods",
        `Mod ${mod.id} references unknown dependencies: ${resolved.missingDependencyIds.join(", ")}`,
      );
    }

    if (resolved.dependencies.length > 0) {
      setPendingDepInstall({
        targetMod: mod,
        dependencies: resolved.dependencies,
        queue: resolved.queue,
      });
      return;
    }

    await runInstallQueue(cleanDir, resolved.queue, mod);
  };

  const sortedMods = useMemo(
    () => sortModsForDisplay(mods, statuses, requiredModIds, lang),
    [mods, statuses, requiredModIds, lang],
  );

  const installedCount = mods.filter((m) => statuses[m.id] === "installed").length;
  const isAnyInstalling = activeInstallingId !== null;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        width={560}
        minWidth={400}
        maxWidth={680}
        maxHeight={500}
      >
        <DialogHeader>
          <Row gap={8} align="center" style={{ flexGrow: 1, minWidth: 0, flexWrap: "wrap" }}>
            <DialogTitle>{t("mods.title")}</DialogTitle>
            <Badge variant="secondary">
              {t("mods.installedCount")
                .replace("{installed}", String(installedCount))
                .replace("{total}", String(mods.length))}
            </Badge>
          </Row>
          <DialogClose />
        </DialogHeader>

        <DialogDescription>{t("mods.description")}</DialogDescription>

        <DialogBody>
          <Column gap={10} style={{ width: "100%" }}>
            {mods.length === 0 && !loading ? (
              <Row justify="center" style={{ width: "100%", padding: 16 }}>
                <P style={{ color: theme.colors.mutedFg }}>{t("mods.noMods")}</P>
              </Row>
            ) : null}

            {sortedMods.map((mod) => {
              const status = statuses[mod.id] || "not_installed";
              const isRequired = requiredModIds.includes(mod.id);
              const isCurrentInstalling = activeInstallingId === mod.id;
              const rawSize =
                mod.size ??
                (mod as unknown as Record<string, unknown>).size_bytes ??
                (mod as unknown as Record<string, unknown>).file_size;
              const sizeStr = formatByteSize(rawSize as number | string | undefined);
              const desc = mod.description?.trim()
                ? mod.description.trim()
                : t("mods.noDescription");

              return (
                <div
                  key={mod.id}
                  style={{
                    display: "flex",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    backgroundColor: theme.colors.popover,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radius.md,
                    padding: 12,
                    gap: 12,
                  }}
                >
                  <Column gap={5} style={{ flexGrow: 1, minWidth: 0 }}>
                    <P
                      style={{
                        fontWeight: "bold",
                        fontSize: 14,
                        color: theme.colors.fg,
                      }}
                    >
                      {mod.name}
                    </P>

                    <Row gap={6} align="center" style={{ flexWrap: "wrap" }}>
                      {!(isRequired && status === "installed") && (
                        <Badge
                          variant={
                            status === "installed"
                              ? "success"
                              : status === "update_available"
                                ? "outline"
                                : "destructive"
                          }
                        >
                          {status === "installed"
                            ? t("mods.installed")
                            : status === "update_available"
                              ? t("mods.updateAvailable")
                              : t("mods.notInstalled")}
                        </Badge>
                      )}

                      {isRequired && <Badge variant="default">{t("mods.required")}</Badge>}

                      <Badge variant="secondary">{sizeStr}</Badge>
                    </Row>

                    <P
                      style={{
                        fontSize: 12,
                        color: theme.colors.mutedFg,
                        lineHeight: 16,
                      }}
                    >
                      {desc}
                    </P>
                  </Column>

                  {status === "installed" && isRequired ? null : (
                    <Button
                      variant={status === "installed" ? "destructive" : "default"}
                      size="sm"
                      disabled={isAnyInstalling}
                      onClick={() => handleToggleMod(mod)}
                      style={{ flexShrink: 0 }}
                    >
                      <Row gap={6} align="center">
                        {isCurrentInstalling ? (
                          installProgressText ||
                          (status === "installed" ? t("mods.uninstalling") : t("mods.installing"))
                        ) : status === "installed" ? (
                          <>
                            <Trash2 size={13} color={theme.colors.destructiveFg} />
                            {t("mods.uninstall")}
                          </>
                        ) : status === "update_available" ? (
                          <>
                            <RefreshCw size={13} color={theme.colors.fg} />
                            {t("mods.update")}
                          </>
                        ) : (
                          <>
                            <Download size={13} color={theme.colors.primaryFg} />
                            {t("mods.install")}
                          </>
                        )}
                      </Row>
                    </Button>
                  )}
                </div>
              );
            })}
          </Column>
        </DialogBody>
      </Dialog>

      <Dialog
        open={pendingDepInstall !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPendingDepInstall(null);
        }}
        width={440}
        minWidth={340}
        maxWidth={500}
      >
        <DialogHeader>
          <DialogTitle>{t("mods.dependenciesTitle")}</DialogTitle>
          <DialogClose />
        </DialogHeader>

        <DialogDescription>
          {t("mods.dependenciesDesc").replace("{name}", pendingDepInstall?.targetMod.name || "")}
        </DialogDescription>

        <DialogBody>
          <Column gap={8} style={{ width: "100%" }}>
            {(pendingDepInstall?.dependencies || []).map((dep, idx) => {
              const rawSize =
                dep.size ??
                (dep as unknown as Record<string, unknown>).size_bytes ??
                (dep as unknown as Record<string, unknown>).file_size;
              const sizeStr = formatByteSize(rawSize as number | string | undefined);
              return (
                <Row
                  key={dep.id}
                  justify="between"
                  align="center"
                  gap={8}
                  style={{
                    backgroundColor: theme.colors.popover,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radius.sm,
                    paddingTop: 8,
                    paddingBottom: 8,
                    paddingLeft: 10,
                    paddingRight: 10,
                  }}
                >
                  <P style={{ fontSize: 13, color: theme.colors.fg }}>
                    {`${idx + 1}. ${dep.name}`}
                  </P>
                  <Badge variant="secondary">{sizeStr}</Badge>
                </Row>
              );
            })}
          </Column>
        </DialogBody>

        <DialogFooter>
          <Button variant="secondary" size="sm" onClick={() => setPendingDepInstall(null)}>
            {t("install.cancel")}
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => {
              const pending = pendingDepInstall;
              setPendingDepInstall(null);
              if (pending) {
                void runInstallQueue(gameDir.trim(), pending.queue, pending.targetMod);
              }
            }}
          >
            <Row gap={6} align="center">
              <Download size={13} color={theme.colors.primaryFg} />
              {t("mods.install")}
            </Row>
          </Button>
        </DialogFooter>
      </Dialog>

      <Dialog
        open={pendingConflict !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) resolveConflictDecision(false);
        }}
        width={460}
        minWidth={340}
        maxWidth={520}
      >
        <DialogHeader>
          <DialogTitle>{t("mods.conflictTitle")}</DialogTitle>
          <DialogClose />
        </DialogHeader>

        <DialogDescription>
          {t("mods.conflictDesc").replace("{name}", pendingConflict?.mod.name || "")}
        </DialogDescription>

        <DialogBody>
          <Column gap={8} style={{ width: "100%" }}>
            {(pendingConflict?.conflicts || []).map((conflict) => {
              const conflictMod = mods.find((m) => m.id === conflict.modId);
              const visibleFiles = conflict.files.slice(0, 5);
              const remainingCount = conflict.files.length - visibleFiles.length;
              return (
                <Column
                  key={conflict.modId}
                  gap={4}
                  style={{
                    backgroundColor: theme.colors.popover,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radius.sm,
                    paddingTop: 8,
                    paddingBottom: 8,
                    paddingLeft: 10,
                    paddingRight: 10,
                  }}
                >
                  <P style={{ fontSize: 13, fontWeight: "bold", color: theme.colors.fg }}>
                    {conflictMod?.name || conflict.modId}
                  </P>
                  {visibleFiles.map((filePath) => (
                    <Muted key={filePath} style={{ fontSize: 11 }}>
                      {filePath}
                    </Muted>
                  ))}
                  {remainingCount > 0 && (
                    <Muted style={{ fontSize: 11 }}>{`+${remainingCount}`}</Muted>
                  )}
                </Column>
              );
            })}
          </Column>
        </DialogBody>

        <DialogFooter>
          <Button variant="secondary" size="sm" onClick={() => resolveConflictDecision(false)}>
            {t("install.cancel")}
          </Button>
          <Button variant="default" size="sm" onClick={() => resolveConflictDecision(true)}>
            <Row gap={6} align="center">
              <Download size={13} color={theme.colors.primaryFg} />
              {t("mods.install")}
            </Row>
          </Button>
        </DialogFooter>
      </Dialog>
    </>
  );
}
