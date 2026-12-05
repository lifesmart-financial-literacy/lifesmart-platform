import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-sm border border-transparent bg-accent px-2 py-0.5 text-xs font-ui font-semibold text-accent-foreground",
        className,
      )}
      {...props}
    />
  );
}
