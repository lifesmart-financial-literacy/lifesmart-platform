import { useRef, type ReactNode } from "react";
import {
  AnimatePresence,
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
  blur?: string;
}

const getFilter = (v: Variants[string]) => (typeof v === "function" ? undefined : v.filter);

/** Magic UI blur-fade entrance. Reduced motion → opacity only. */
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
  blur = "6px",
  ...props
}: BlurFadeProps) {
  const ref = useRef(null);
  const reduced = usePrefersReducedMotion();
  const inViewResult = useInView(ref, { once: true, margin: inViewMargin });
  const isInView = !inView || inViewResult;
  const travel = Math.min(Math.abs(offset), 16);

  const defaultVariants: Variants = reduced
    ? { hidden: { opacity: 0 }, visible: { opacity: 1 } }
    : {
        hidden: {
          [direction === "left" || direction === "right" ? "x" : "y"]:
            direction === "right" || direction === "down" ? -travel : travel,
          opacity: 0,
          filter: `blur(${blur})`,
        },
        visible: {
          [direction === "left" || direction === "right" ? "x" : "y"]: 0,
          opacity: 1,
          filter: "blur(0px)",
        },
      };

  const combinedVariants = variant ?? defaultVariants;
  const hiddenFilter = getFilter(combinedVariants.hidden);
  const visibleFilter = getFilter(combinedVariants.visible);
  const shouldTransitionFilter =
    !reduced && hiddenFilter != null && visibleFilter != null && hiddenFilter !== visibleFilter;

  return (
    <AnimatePresence>
      <motion.div
        ref={ref}
        initial="hidden"
        animate={isInView ? "visible" : "hidden"}
        exit="hidden"
        variants={combinedVariants}
        transition={{
          delay: 0.04 + delay,
          duration: reduced ? 0.18 : duration,
          ease: [0.22, 1, 0.36, 1],
          ...(shouldTransitionFilter ? { filter: { duration } } : {}),
        }}
        className={className}
        {...props}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
