import { useRef, type ReactNode } from "react";
import {
  motion,
  useInView,
  type MotionProps,
  type UseInViewOptions,
  type Variants,
} from "motion/react";

import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";

type MarginType = UseInViewOptions["margin"];

interface BlurFadeProps extends MotionProps {
  children: ReactNode;
  className?: string;
  variant?: { hidden: { y: number }; visible: { y: number } };
  duration?: number;
  delay?: number;
  /** Entrance travel in px - capped at 16 for LifeSmart motion rules. */
  offset?: number;
  direction?: "up" | "down" | "left" | "right";
  inView?: boolean;
  inViewMargin?: MarginType;
}

/**
 * Magic UI blur-fade entrance, reduced to GPU-composited transform and opacity.
 * Reduced motion collapses the travel to a short fade only.
 */
export function BlurFade({
  children,
  className,
  variant,
  duration = 0.42,
  delay = 0,
  offset = 12,
  direction = "up",
  inView = false,
  inViewMargin = "-40px",
  ...props
}: BlurFadeProps) {
  const ref = useRef(null);
  const reduced = usePrefersReducedMotion();
  const inViewResult = useInView(ref, { once: true, margin: inViewMargin });
  const isInView = !inView || inViewResult;
  const travel = Math.min(Math.abs(offset), 16);
  const axis = direction === "left" || direction === "right" ? "x" : "y";
  const sign = direction === "right" || direction === "down" ? -travel : travel;

  const defaultVariants: Variants = reduced
    ? { hidden: { opacity: 0 }, visible: { opacity: 1 } }
    : {
        hidden: { [axis]: sign, opacity: 0 },
        visible: { [axis]: 0, opacity: 1 },
      };

  const combinedVariants = (variant as Variants | undefined) ?? defaultVariants;

  return (
    <motion.div
      ref={ref}
      initial="hidden"
      animate={isInView ? "visible" : "hidden"}
      variants={combinedVariants}
      transition={{
        delay: 0.04 + delay,
        duration: reduced ? 0.18 : duration,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  );
}
