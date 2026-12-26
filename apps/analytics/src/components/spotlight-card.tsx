import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Frosted glass card with a cursor-tracked monochrome spotlight.
 * The pointer position is set on the element by `useSpotlight`; only opacity changes.
 */
export function SpotlightCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("card-surface card-interactive", className)}>{children}</div>;
}
