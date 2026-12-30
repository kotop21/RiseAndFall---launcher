import type { StyleDesc } from "@gpuix/react";
import { AnimatePresence } from "@gpuix/react";
import {
  Dialog as GpuixDialog,
  DialogBackdrop,
  DialogPopup,
  DialogPortal,
} from "@gpuix/react/dialog";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
} from "react";

import { X } from "@/icon";

import { isLowSpecMode, safeMotion as motion } from "../motion-compat";
import { theme } from "../theme";
import { Button } from "./button";
import { isToastActive } from "./toast";
import { useViewVisibility } from "./view";

/**
 * Kept as a lightweight passthrough for backwards compatibility.
 * Dialogs now render directly into a native `@gpuix/react/dialog` full-window
 * anchored portal layer without a global store.
 */
export function DialogProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

interface DialogContextValue {
  onClose: () => void;
}

const DialogContext = createContext<DialogContextValue | null>(null);

export function useDialog() {
  const ctx = useContext(DialogContext);
  if (!ctx) {
    throw new Error("useDialog must be used within a <Dialog />");
  }
  return ctx;
}

export interface DialogProps {
  open?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onClose?: () => void;
  /** Called when a parent view requests forced dismissal (e.g. `dismissDialogs: true`). */
  onForceClose?: () => void;
  children?: ReactNode;
  closeOnOutsideClick?: boolean;
  width?: number | string;
  minWidth?: number | string;
  maxWidth?: number | string;
  maxHeight?: number | string;
  style?: StyleDesc;
}

export interface DialogHeaderProps {
  children?: ReactNode;
  style?: StyleDesc;
}

export interface DialogTitleProps {
  children: ReactNode;
  style?: StyleDesc;
}

export interface DialogDescriptionProps {
  children: ReactNode;
  style?: StyleDesc;
}

export interface DialogBodyProps {
  children: ReactNode;
  style?: StyleDesc;
}

export interface DialogFooterProps {
  children: ReactNode;
  style?: StyleDesc;
}

export interface DialogCloseProps {
  children?: ReactNode;
  onClick?: () => void;
  style?: StyleDesc;
}

export function DialogTitle({ children, style = {} }: DialogTitleProps) {
  return (
    <text
      style={{
        fontFamily: theme.fontFamily,
        fontSize: 16,
        fontWeight: "bold",
        color: theme.colors.fg,
        userSelect: "none",
        ...style,
      }}
    >
      {children}
    </text>
  );
}

export function DialogDescription({ children, style = {} }: DialogDescriptionProps) {
  if (typeof children === "string") {
    return (
      <div
        style={{
          paddingLeft: 16,
          paddingRight: 16,
          paddingTop: 2,
          paddingBottom: 6,
        }}
      >
        <text
          style={{
            fontFamily: theme.fontFamily,
            fontSize: 13,
            color: theme.colors.mutedFg,
            lineHeight: 18,
            userSelect: "none",
            ...style,
          }}
        >
          {children}
        </text>
      </div>
    );
  }

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 6,
        paddingLeft: 16,
        paddingRight: 16,
        paddingTop: 2,
        paddingBottom: 6,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function DialogClose({ children, onClick, style = {} }: DialogCloseProps) {
  const ctx = useContext(DialogContext);

  const handleClick = () => {
    onClick?.();
    ctx?.onClose?.();
  };

  if (children) {
    return (
      <div onClick={handleClick} style={{ display: "contents" }}>
        {children}
      </div>
    );
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={handleClick}
      style={{
        width: 28,
        height: 28,
        borderRadius: theme.radius.sm,
        flexShrink: 0,
        ...style,
      }}
    >
      <X size={15} color={theme.colors.mutedFg} />
    </Button>
  );
}

export function DialogHeader({ children, style = {} }: DialogHeaderProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        width: "100%",
        paddingLeft: 16,
        paddingRight: 16,
        paddingTop: 16,
        paddingBottom: 4,
        gap: 10,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function DialogBody({ children, style = {} }: DialogBodyProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        flexGrow: 1,
        flexShrink: 1,
        minHeight: 0,
        overflowY: "scroll",
        overflowX: "hidden",
        scrollbarColor: theme.colors.border,
        scrollbarWidth: 6,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: "100%",
          paddingLeft: 16,
          paddingRight: 16,
          paddingTop: 8,
          paddingBottom: 16,
          ...style,
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function DialogFooter({ children, style = {} }: DialogFooterProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "flex-end",
        width: "100%",
        paddingLeft: 16,
        paddingRight: 16,
        paddingTop: 12,
        paddingBottom: 12,
        backgroundColor: theme.colors.card,
        borderTopWidth: 1,
        borderColor: theme.colors.border,
        borderBottomLeftRadius: theme.radius.lg,
        borderBottomRightRadius: theme.radius.lg,
        gap: 8,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function Dialog({
  open,
  isOpen,
  onOpenChange,
  onClose,
  onForceClose,
  children,
  closeOnOutsideClick = true,
  width = 520,
  minWidth = 360,
  maxWidth = 680,
  maxHeight = 480,
  style = {},
}: DialogProps) {
  const isVisible = open !== undefined ? open : (isOpen ?? false);
  const { isActive: isViewActive, registerOpenDialog, dismissVersion } = useViewVisibility();
  const id = useId();
  const lowSpec = isLowSpecMode();

  const handleClose = useCallback(() => {
    onOpenChange?.(false);
    onClose?.();
  }, [onOpenChange, onClose]);

  useEffect(() => {
    if (!isVisible) return;
    return registerOpenDialog(id);
  }, [isVisible, id, registerOpenDialog]);

  const lastDismissVersionRef = useRef(dismissVersion);
  useEffect(() => {
    if (dismissVersion !== lastDismissVersionRef.current) {
      lastDismissVersionRef.current = dismissVersion;
      if (isVisible) {
        if (onForceClose) {
          onForceClose();
        } else {
          handleClose();
        }
      }
    }
  }, [dismissVersion, isVisible, onForceClose, handleClose]);

  const handleOutsidePress = useCallback(() => {
    if (isToastActive()) {
      return;
    }
    if (closeOnOutsideClick) {
      handleClose();
    }
  }, [closeOnOutsideClick, handleClose]);

  if (!isViewActive) {
    return null;
  }

  const transitionConfig = lowSpec
    ? { duration: 0 }
    : {
        duration: 0.16,
        ease: "easeOut" as const,
      };

  return (
    <AnimatePresence>
      {isVisible ? (
        <GpuixDialog
          key={id}
          open
          modal
          disablePointerDismissal={!closeOnOutsideClick}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              if (isToastActive()) return;
              handleClose();
            }
          }}
        >
          <DialogPortal>
            <DialogBackdrop
              onMouseDown={handleOutsidePress}
              style={{
                backgroundColor: "transparent",
              }}
            />
            <motion.div
              initial={lowSpec ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={transitionConfig}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                width: "100%",
                height: "100%",
                backgroundColor: "rgba(0, 0, 0, 0.6)",
                pointerEvents: "none",
              }}
            />
            <DialogPopup
              style={{
                position: "relative",
              }}
            >
              <DialogContext.Provider value={{ onClose: handleClose }}>
                <motion.div
                  initial={lowSpec ? false : { opacity: 0, top: 12 }}
                  animate={{ opacity: 1, top: 0 }}
                  exit={{ opacity: 0, top: 12 }}
                  transition={transitionConfig}
                  style={{
                    position: "relative",
                    width,
                    minWidth,
                    maxWidth,
                    maxHeight,
                    display: "flex",
                    flexDirection: "column",
                    backgroundColor: theme.colors.bg,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radius.lg,
                    overflow: "hidden",
                    boxShadow: {
                      offsetX: 0,
                      offsetY: 8,
                      blurRadius: 24,
                      spreadRadius: 0,
                      color: "#000000",
                    },
                    ...style,
                  }}
                >
                  {children}
                </motion.div>
              </DialogContext.Provider>
            </DialogPopup>
          </DialogPortal>
        </GpuixDialog>
      ) : null}
    </AnimatePresence>
  );
}
