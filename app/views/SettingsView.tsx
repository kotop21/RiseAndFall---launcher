import {
  GameProfiles,
  SettingsActions,
  SettingsIntegrations,
  SettingsLanguage,
} from "@/components/settings";
import { ArrowLeft } from "@/icon";
import type { LauncherConfig } from "@/lib/config/types";
import { useTranslation } from "@/lib/lang";
import { Button, Column, H2, Muted, Row, ScrollArea, Separator, theme, useToast } from "@/ui";

interface SettingsViewProps {
  config: LauncherConfig;
  onChangeConfig: (nextConfig: LauncherConfig) => Promise<void> | void;
  onBack?: () => void;
  onOpenInstall?: (targetDir?: string) => void;
  onOpenNewInstall?: () => void;
}

export function SettingsView({
  config,
  onChangeConfig,
  onBack,
  onOpenInstall,
  onOpenNewInstall,
}: SettingsViewProps) {
  const { t } = useTranslation();
  const { toast } = useToast();

  const handleOpenNewInstallClick = () => {
    const configuredCount = config.gameProfiles?.filter((p) => Boolean(p.path?.trim())).length || 0;
    if (configuredCount >= 5) {
      toast({
        description: t("toasts.allSlotsFilledDesc"),
        type: "warn",
      });
      return;
    }
    onOpenNewInstall?.();
  };

  return (
    <ScrollArea direction="vertical" style={{ flexGrow: 1, width: "100%", height: "100%" }}>
      <Column gap={20} style={{ width: "100%", padding: 24 }}>
        <Row gap={12} align="center">
          <Button
            variant="ghost"
            size="sm"
            onClick={onBack}
            style={{
              width: 36,
              height: 36,
              paddingLeft: 0,
              paddingRight: 0,
            }}
          >
            <ArrowLeft size={18} color={theme.colors.fg} />
          </Button>

          <Column gap={2}>
            <H2 style={{ color: theme.colors.fg }}>{t("settings.title")}</H2>
            <Muted>{t("settings.subtitle")}</Muted>
          </Column>
        </Row>

        <Separator orientation="horizontal" />

        <GameProfiles
          config={config}
          onChangeConfig={onChangeConfig}
          onOpenInstall={onOpenInstall}
        />

        <Separator orientation="horizontal" />

        <SettingsLanguage config={config} onChangeConfig={onChangeConfig} />

        <SettingsIntegrations config={config} onChangeConfig={onChangeConfig} />

        <Separator orientation="horizontal" />

        <SettingsActions
          gameDir={config.gameDir}
          onOpenNewInstall={handleOpenNewInstallClick}
          isNewInstallDisabled={
            (config.gameProfiles?.filter((p) => Boolean(p.path?.trim())).length || 0) >= 5
          }
        />
      </Column>
    </ScrollArea>
  );
}
