import type { StyleDesc } from "@gpuix/react";
import { AnimatePresence, DismissableLayer } from "@gpuix/react";
import { type ReactNode, useState } from "react";

import { safeMotion as motion } from "@/components/ui/motion-compat";

import { theme } from "../theme";

export type PopoverSide = "top" | "bottom" | "left" | "right";
export type PopoverAlign = "start" | "center" | "end";

export interface PopoverTriggerProps {
  isOpen: boolean;
  toggle: () => void;
  open: () => void;
  close: () => void;
}

export interface PopoverProps {
  trigger: (props: PopoverTriggerProps) => ReactNode;
  children: ReactNode;
  side?: PopoverSide;
  align?: PopoverAlign;
  width?: number;
  offset?: number;
  style?: StyleDesc;
}

export function Popover({
  trigger,
  children,
  side = "bottom",
  align = "start",
  width = 200,
  offset = 6,
  style,
}: PopoverProps) {
  const [isOpen, setIsOpen] = useState(false);

  const close = () => setIsOpen(false);
  const toggle = () => setIsOpen((prev) => !prev);
  const open = () => setIsOpen(true);

  const getMargin = (): StyleDesc => {
    switch (side) {
      case "bottom":
        return { marginTop: offset };
      case "top":
        return { marginBottom: offset };
      case "right":
        return { marginLeft: offset };
      case "left":
        return { marginRight: offset };
    }
  };

  return (
    <div style={{ position: "relative", display: "inline-flex" }}>
      {trigger({ isOpen, toggle, open, close })}

      <AnimatePresence>
        {isOpen ? (
          <anchored
            key="popover-layer"
            side={side}
            align={align}
            style={{
              position: "absolute",
              ...getMargin(),
            }}
          >
            <DismissableLayer onEscapeKeyDown={close}>
              <div onMouseDownOutside={close}>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.12 }}
                  style={{
                    width,
                    backgroundColor: theme.colors.popover,
                    borderColor: theme.colors.border,
                    borderWidth: 1,
                    borderRadius: theme.radius.md,
                    padding: 4,
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                    ...style,
                  }}
                >
                  {children}
                </motion.div>
              </div>
            </DismissableLayer>
          </anchored>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export interface PopoverItemProps {
  children: ReactNode;
  onClick?: () => void;
  destructive?: boolean;
  disabled?: boolean;
  style?: StyleDesc;
}

export function PopoverItem({
  children,
  onClick,
  destructive = false,
  disabled = false,
  style,
}: PopoverItemProps) {
  return (
    <div
      tabIndex={disabled ? -1 : 0}
      onClick={disabled ? undefined : onClick}
      style={{
        paddingLeft: 8,
        paddingRight: 8,
        paddingTop: 6,
        paddingBottom: 6,
        borderRadius: theme.radius.sm,
        fontSize: 13,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.5 : 1,
        backgroundColor: "transparent",
        color: destructive ? theme.colors.destructive : theme.colors.fg,
        hover: disabled
          ? undefined
          : {
              backgroundColor: destructive ? theme.colors.destructive : theme.colors.muted,
              color: destructive ? theme.colors.destructiveFg : theme.colors.fg,
            },
        focusVisible: disabled
          ? undefined
          : {
              outlineWidth: 1,
              outlineColor: theme.colors.ring,
              outlineOffset: -1,
            },
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-start",
        ...style,
      }}
    >
      <text
        style={{
          fontFamily: theme.fontFamily,
          color: destructive ? theme.colors.destructive : theme.colors.fg,
          fontSize: 13,
        }}
      >
        {children}
      </text>
    </div>
  );
}
