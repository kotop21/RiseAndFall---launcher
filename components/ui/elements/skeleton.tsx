import type { StyleDesc } from "@gpuix/react";
import { useEffect, useState } from "react";

import { isLowSpecMode, safeMotion as motion } from "../motion-compat";
import { theme } from "../theme";

export function Skeleton({ style = {} }: { style?: StyleDesc }) {
  const lowSpec = isLowSpecMode();
  const [pulsed, setPulsed] = useState(false);

  useEffect(() => {
    if (lowSpec) return;
    const interval = setInterval(() => {
      setPulsed((prev) => !prev);
    }, 800);
    return () => clearInterval(interval);
  }, [lowSpec]);

  return (
    <motion.div
      animate={{
        opacity: lowSpec ? 0.6 : pulsed ? 0.35 : 0.8,
      }}
      transition={{
        duration: lowSpec ? 0 : 0.8,
        ease: "easeInOut",
      }}
      style={{
        backgroundColor: theme.colors.muted,
        borderRadius: theme.radius.md,
        ...style,
      }}
    />
  );
}
