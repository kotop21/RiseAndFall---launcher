import type { MotionStyle, MotionTransition, StyleDesc } from "@gpuix/react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { safeMotion as motion } from "@/components/ui/motion-compat";
import { logger } from "@/lib/logger";

let isMotionDisabledGlobal = false;

export function setDisableMotionAnimations(disabled: boolean) {
  isMotionDisabledGlobal = disabled;
}

export function isMotionAnimationsDisabled(): boolean {
  return isMotionDisabledGlobal;
}

export interface SetViewOptions {
  /** Force-close and reset any open dialogs on the target view when navigating to it. */
  dismissDialogs?: boolean;
}

export interface ViewVisibilityContextValue {
  isActive: boolean;
  registerOpenDialog: (id: string) => () => void;
  dismissVersion: number;
}

const noopRegister = () => () => {};

const ViewVisibilityContext = createContext<ViewVisibilityContextValue>({
  isActive: true,
  registerOpenDialog: noopRegister,
  dismissVersion: 0,
});

/**
 * Returns full visibility and dialog coordination context for the enclosing `<View>`.
 */
export function useViewVisibility(): ViewVisibilityContextValue {
  return useContext(ViewVisibilityContext);
}

/**
 * Returns whether the enclosing `<View>` is currently active.
 * Always `true` outside a `<View>` or for non-`keepMounted` views.
 */
export function useIsViewActive(): boolean {
  return useContext(ViewVisibilityContext).isActive;
}

export type ViewTransition =
  | "slide-down"
  | "slide-up"
  | "slide-left"
  | "slide-right"
  | "fade"
  | "none";

interface ViewContextType {
  activeView: string;
  setView: (id: string, options?: SetViewOptions) => void;
  defaultTransition: ViewTransition;
  duration: number;
  dismissViewDialogs: (viewId: string) => void;
  getDismissVersion: (viewId: string) => number;
}

const ViewContext = createContext<ViewContextType | null>(null);

export function useViews() {
  const ctx = useContext(ViewContext);
  if (!ctx) {
    throw new Error("useViews must be used within <Views />");
  }
  return ctx;
}

export interface ViewsProps {
  value?: string;
  defaultValue?: string;
  defaultTransition?: ViewTransition;
  duration?: number;
  onValueChange?: (id: string, options?: SetViewOptions) => void;
  children: ReactNode;
}

export function Views({
  value,
  defaultValue = "",
  defaultTransition = "fade",
  duration = 0.15,
  onValueChange,
  children,
}: ViewsProps) {
  const [internalView, setInternalView] = useState(defaultValue);
  const [dismissVersions, setDismissVersions] = useState<Record<string, number>>({});
  const activeView = value !== undefined ? value : internalView;
  const prevViewRef = useRef<string | null>(null);

  useEffect(() => {
    if (activeView && prevViewRef.current !== activeView) {
      logger.info("view", `switched to: ${activeView}`);
      prevViewRef.current = activeView;
    }
  }, [activeView]);

  const dismissViewDialogs = useCallback((viewId: string) => {
    setDismissVersions((prev) => ({
      ...prev,
      [viewId]: (prev[viewId] ?? 0) + 1,
    }));
  }, []);

  const getDismissVersion = useCallback(
    (viewId: string) => dismissVersions[viewId] ?? 0,
    [dismissVersions],
  );

  const setView = useCallback(
    (id: string, options?: SetViewOptions) => {
      if (options?.dismissDialogs) {
        dismissViewDialogs(id);
      }
      if (value === undefined) {
        setInternalView(id);
      }
      onValueChange?.(id, options);
    },
    [dismissViewDialogs, onValueChange, value],
  );

  return (
    <ViewContext.Provider
      value={{
        activeView,
        setView,
        defaultTransition,
        duration,
        dismissViewDialogs,
        getDismissVersion,
      }}
    >
      {children}
    </ViewContext.Provider>
  );
}

export interface ViewProps {
  id: string;
  transition?: ViewTransition;
  duration?: number;
  offset?: number;
  /** Keep mounted (hidden with `display: "none"`) after first visit so dialogs and local state persist. */
  keepMounted?: boolean;
  style?: StyleDesc;
  children: ReactNode;
}

export function View({
  id,
  transition,
  duration,
  offset = 20,
  keepMounted = false,
  style = {},
  children,
}: ViewProps) {
  const ctx = useViews();
  const isActive = ctx.activeView === id;
  const hasBeenActiveRef = useRef(isActive);
  const openDialogsRef = useRef<Set<string>>(new Set());

  if (isActive) {
    hasBeenActiveRef.current = true;
  }

  const registerOpenDialog = useCallback((dialogId: string) => {
    openDialogsRef.current.add(dialogId);
    return () => {
      openDialogsRef.current.delete(dialogId);
    };
  }, []);

  const dismissVersion = ctx.getDismissVersion(id);

  const visibilityValue = useMemo<ViewVisibilityContextValue>(
    () => ({
      isActive,
      registerOpenDialog,
      dismissVersion,
    }),
    [isActive, registerOpenDialog, dismissVersion],
  );

  if (!isActive && (!keepMounted || !hasBeenActiveRef.current)) {
    return null;
  }

  const selectedTransition = transition ?? ctx.defaultTransition;
  const selectedDuration = duration ?? ctx.duration;
  const skipViewAnimation = isActive && openDialogsRef.current.size > 0;

  const inactiveHiddenStyle: StyleDesc = {
    position: "absolute",
    top: 0,
    left: 0,
    width: 0,
    height: 0,
    minWidth: 0,
    minHeight: 0,
    overflow: "hidden",
    visibility: "hidden",
    pointerEvents: "none",
  };

  // Если отключены анимации или transition === "none" — рендерим чистый div
  if (isMotionDisabledGlobal || selectedTransition === "none") {
    return (
      <ViewVisibilityContext.Provider value={visibilityValue}>
        <div
          style={
            isActive
              ? {
                  display: "flex",
                  flexDirection: "column",
                  width: "100%",
                  ...style,
                }
              : {
                  ...style,
                  ...inactiveHiddenStyle,
                }
          }
        >
          {children}
        </div>
      </ViewVisibilityContext.Provider>
    );
  }

  const transConfig: MotionTransition =
    !isActive || skipViewAnimation
      ? { duration: 0 }
      : {
          duration: selectedDuration,
          ease: "easeOut",
        };

  let initial: MotionStyle = { opacity: 0 };
  let animate: MotionStyle = { opacity: 1 };

  switch (selectedTransition) {
    case "slide-down":
      initial = { opacity: 0, top: -offset };
      animate = { opacity: 1, top: 0 };
      break;
    case "slide-up":
      initial = { opacity: 0, top: offset };
      animate = { opacity: 1, top: 0 };
      break;
    case "slide-left":
      initial = { opacity: 0, left: offset };
      animate = { opacity: 1, left: 0 };
      break;
    case "slide-right":
      initial = { opacity: 0, left: -offset };
      animate = { opacity: 1, left: 0 };
      break;
    default:
      initial = { opacity: 0 };
      animate = { opacity: 1 };
      break;
  }

  return (
    <ViewVisibilityContext.Provider value={visibilityValue}>
      <motion.div
        key={id}
        initial={skipViewAnimation ? false : initial}
        animate={isActive ? animate : initial}
        transition={transConfig}
        style={
          isActive
            ? {
                position: "relative",
                display: "flex",
                flexDirection: "column",
                width: "100%",
                ...style,
              }
            : {
                ...style,
                ...inactiveHiddenStyle,
              }
        }
      >
        {children}
      </motion.div>
    </ViewVisibilityContext.Provider>
  );
}

export interface ViewTriggerProps {
  target: string;
  dismissDialogs?: boolean;
  children: ReactNode | ((props: { isActive: boolean; select: () => void }) => ReactNode);
  onClick?: () => void;
}

export function ViewTrigger({ target, dismissDialogs, children, onClick }: ViewTriggerProps) {
  const { activeView, setView } = useViews();
  const isActive = activeView === target;

  const select = () => {
    setView(target, dismissDialogs ? { dismissDialogs: true } : undefined);
    onClick?.();
  };

  if (typeof children === "function") {
    return <>{children({ isActive, select })}</>;
  }

  return (
    <div onClick={select} style={{ display: "contents" }}>
      {children}
    </div>
  );
}
