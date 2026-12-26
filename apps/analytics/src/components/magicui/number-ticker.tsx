import { useEffect, useState, type ComponentPropsWithoutRef } from "react";
import { useMotionValue, useSpring } from "motion/react";

import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { cn } from "@/lib/utils";

interface NumberTickerProps extends ComponentPropsWithoutRef<"span"> {
  value: number;
  startValue?: number;
  direction?: "up" | "down";
  delay?: number;
  decimalPlaces?: number;
}

function formatNumber(n: number, decimalPlaces: number): string {
  if (Math.abs(n) >= 10_000) {
    return new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(
      n,
    );
  }
  return new Intl.NumberFormat("en-GB", {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  }).format(n);
}

/**
 * Magic UI–style number ticker. Animates on mount (no in-view gate) so KPIs below
 * the fold still settle to the real value; respects prefers-reduced-motion.
 */
export function NumberTicker({
  value,
  startValue = 0,
  direction = "up",
  delay = 0,
  className,
  decimalPlaces = 0,
  ...props
}: NumberTickerProps) {
  const reduced = usePrefersReducedMotion();
  const [display, setDisplay] = useState(() => (reduced ? value : startValue));
  const motionValue = useMotionValue(direction === "down" ? value : startValue);
  // LifeSmart soft spring token (stiffness 260, damping 30, mass 0.9).
  const springValue = useSpring(motionValue, { stiffness: 260, damping: 30, mass: 0.9 });

  useEffect(() => {
    if (reduced) {
      setDisplay(value);
      return;
    }
    const timer = setTimeout(() => {
      motionValue.set(direction === "down" ? startValue : value);
    }, delay * 1000);
    return () => clearTimeout(timer);
  }, [motionValue, delay, value, direction, startValue, reduced]);

  useEffect(() => {
    if (reduced) return;
    return springValue.on("change", (latest) => {
      setDisplay(Number(latest.toFixed(decimalPlaces)));
    });
  }, [springValue, decimalPlaces, reduced]);

  return (
    <span className={cn("inline-block tabular-nums tracking-tight", className)} {...props}>
      {formatNumber(display, decimalPlaces)}
    </span>
  );
}
