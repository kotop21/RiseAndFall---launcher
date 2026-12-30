import type { StyleDesc } from "@gpuix/react";
import type { ReactNode } from "react";

import { useFeatureBadge } from "@/lib/features";

import { theme } from "../theme";
import { useTooltipTrigger } from "./tooltip";

export interface FlexProps {
  children: ReactNode;
  direction?: "row" | "column";
  align?: "start" | "center" | "end" | "stretch";
  justify?: "start" | "center" | "end" | "between" | "around";
  gap?: number;
  style?: StyleDesc;
  featureId?: string;
}

export function Flex({
  children,
  direction = "row",
  align = "stretch",
  justify = "start",
  gap = 0,
  style = {},
  featureId,
}: FlexProps) {
  const alignMap: Record<"start" | "center" | "end" | "stretch", string> = {
    start: "flex-start",
    center: "center",
    end: "flex-end",
    stretch: "stretch",
  };
  const justifyMap: Record<"start" | "center" | "end" | "between" | "around", string> = {
    start: "flex-start",
    center: "center",
    end: "flex-end",
    between: "space-between",
    around: "space-around",
  };

  const { badgeHandlers } = useFeatureBadge(featureId);
  const tooltipHandlers = useTooltipTrigger({
    onMouseEnter: featureId ? badgeHandlers.onMouseEnter : undefined,
    onMouseLeave: featureId ? badgeHandlers.onMouseLeave : undefined,
  });

  return (
    <div
      {...tooltipHandlers}
      onClick={featureId ? badgeHandlers.onClick : undefined}
      style={{
        display: "flex",
        flexDirection: direction,
        alignItems: alignMap[align],
        justifyContent: justifyMap[justify],
        gap,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export interface RowProps {
  children: ReactNode;
  align?: "start" | "center" | "end" | "stretch";
  justify?: "start" | "center" | "end" | "between";
  gap?: number;
  style?: StyleDesc;
  featureId?: string;
}

export function Row({
  children,
  align = "center",
  justify = "start",
  gap = 8,
  style = {},
  featureId,
}: RowProps) {
  return (
    <Flex
      direction="row"
      align={align}
      justify={justify}
      gap={gap}
      style={style}
      featureId={featureId}
    >
      {children}
    </Flex>
  );
}

export interface ColumnProps {
  children: ReactNode;
  align?: "start" | "center" | "end" | "stretch";
  justify?: "start" | "center" | "end" | "between";
  gap?: number;
  style?: StyleDesc;
  featureId?: string;
}

export function Column({
  children,
  align = "stretch",
  justify = "start",
  gap = 8,
  style = {},
  featureId,
}: ColumnProps) {
  return (
    <Flex
      direction="column"
      align={align}
      justify={justify}
      gap={gap}
      style={style}
      featureId={featureId}
    >
      {children}
    </Flex>
  );
}

export function ScreenContainer({
  children,
  padding = 24,
  style = {},
}: {
  children: ReactNode;
  padding?: number;
  style?: StyleDesc;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        width: "100%",
        backgroundColor: theme.colors.bg,
        fontFamily: theme.fontFamily,
        minHeight: 0,
        minWidth: 0,
        ...style,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flexGrow: 1,
          minHeight: 0,
          minWidth: 0,
          overflowY: "scroll",
          padding,
        }}
      >
        {children}
      </div>
    </div>
  );
}
