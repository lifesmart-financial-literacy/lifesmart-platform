import type { CSSProperties, ComponentPropsWithoutRef, ReactNode } from "react";
import { motion } from "motion/react";
import {
  ENTER_OFFSET_PX,
  fadeIn,
  fadeUp,
  reducedFade,
  stagger as staggerVariants,
  transition,
} from "./presets.js";
import { usePrefersReducedMotion } from "./use-prefers-reduced-motion.js";

type RevealProps = {
  children: ReactNode;
  className?: string;
  /** Fade only, even when motion is allowed. */
  fade?: boolean;
};

/** One-shot entrance. Travels 16px or less; reduced motion fades only. */
export function Reveal({ children, className, fade = false }: RevealProps) {
  const reduced = usePrefersReducedMotion();
  const variants = reduced || fade ? reducedFade : fadeUp;
  return (
    <motion.div className={className} variants={variants} initial="hidden" animate="show">
      {children}
    </motion.div>
  );
}

type StaggerProps = {
  children: ReactNode;
  className?: string;
  staggerChildren?: number;
  delayChildren?: number;
};

/** Staggers child `Reveal` / motion elements that declare `variants`. */
export function Stagger({ children, className, staggerChildren, delayChildren = 0 }: StaggerProps) {
  return (
    <motion.div
      className={className}
      variants={staggerVariants(staggerChildren, delayChildren)}
      initial="hidden"
      animate="show"
    >
      {children}
    </motion.div>
  );
}

type PageTransitionProps = {
  children: ReactNode;
  className?: string;
};

/** Short fade + translate for a route or step change. */
export function PageTransition({ children, className }: PageTransitionProps) {
  const reduced = usePrefersReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: ENTER_OFFSET_PX }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
      transition={reduced ? transition.fast : transition.base}
    >
      {children}
    </motion.div>
  );
}

type PressableProps = ComponentPropsWithoutRef<typeof motion.button>;

/** Button (or button-styled control) with hover lift and press scale. */
export function Pressable({ children, disabled, ...rest }: PressableProps) {
  const reduced = usePrefersReducedMotion();
  const live = !reduced && !disabled;
  return (
    <motion.button
      type="button"
      {...rest}
      disabled={disabled}
      whileHover={live ? { y: -2 } : undefined}
      whileTap={live ? { scale: 0.98, y: 0 } : undefined}
      transition={transition.fast}
    >
      {children}
    </motion.button>
  );
}

type SkeletonProps = {
  className?: string;
  style?: CSSProperties;
  width?: string | number;
  height?: string | number;
  radius?: string | number;
};

/** Layout-shaped loading placeholder. Pulses unless reduced motion is on. */
export function Skeleton({ className, style, width, height, radius }: SkeletonProps) {
  const reduced = usePrefersReducedMotion();
  return (
    <motion.div
      className={className}
      aria-hidden
      animate={reduced ? { opacity: 0.5 } : { opacity: [0.4, 0.85, 0.4] }}
      transition={
        reduced ? { duration: 0 } : { duration: 1.2, repeat: Infinity, ease: "easeInOut" }
      }
      style={{
        display: "block",
        background: "currentColor",
        borderRadius: radius ?? 999,
        width: width ?? "100%",
        height: height ?? 14,
        ...style,
      }}
    />
  );
}

export const fade = { fadeIn, fadeUp };
