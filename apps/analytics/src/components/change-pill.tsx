import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function ChangePill({ value, className }: { value: number | null; className?: string }) {
  if (value === null) {
    return (
      <Badge variant="muted" className={cn("gap-1 font-normal", className)}>
        <Minus className="size-3" aria-hidden />
        new
      </Badge>
    );
  }
  if (value === 0) {
    return (
      <Badge variant="muted" className={cn("gap-1 font-normal", className)}>
        <Minus className="size-3" aria-hidden />
        0%
      </Badge>
    );
  }
  const up = value > 0;
  return (
    <Badge variant={up ? "ok" : "warn"} className={cn("gap-1 font-normal", className)}>
      {up ? (
        <ArrowUpRight className="size-3" aria-hidden />
      ) : (
        <ArrowDownRight className="size-3" aria-hidden />
      )}
      {Math.abs(value).toFixed(Math.abs(value) >= 10 ? 0 : 1)}%
    </Badge>
  );
}
