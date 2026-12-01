import { motion, useMotionTemplate, useMotionValue } from "motion/react";
import type { MouseEvent, ReactNode } from "react";

import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { cn } from "@/lib/utils";

/**
 * React Bits–inspired spotlight hover on a card surface.
 * Only animates opacity/background via a radial gradient — never layout.
 */
export function SpotlightCard({
  children,
  className,
  color = "color-mix(in srgb, var(--primary) 22%, transparent)",
}: {
  children: ReactNode;
  className?: string;
  color?: string;
}) {
  const reduced = usePrefersReducedMotion();
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);

  function onMove(e: MouseEvent<HTMLDivElement>) {
    if (reduced) return;
    const { left, top } = e.currentTarget.getBoundingClientRect();
    mouseX.set(e.clientX - left);
    mouseY.set(e.clientY - top);
  }

  const background = useMotionTemplate`radial-gradient(220px circle at ${mouseX}px ${mouseY}px, ${color}, transparent 65%)`;

  return (
    <div
      onMouseMove={onMove}
      className={cn(
        "group relative overflow-hidden rounded-lg border bg-card text-card-foreground shadow-card transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5",
        className,
      )}
    >
      {!reduced && (
        <motion.div
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-[180ms] group-hover:opacity-100"
          style={{ background }}
          aria-hidden
        />
      )}
      <div className="relative z-[1]">{children}</div>
    </div>
  );
}
