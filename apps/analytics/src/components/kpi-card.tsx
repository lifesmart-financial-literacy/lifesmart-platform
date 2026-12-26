import { NumberTicker } from "@/components/magicui/number-ticker";
import { ChangePill } from "@/components/change-pill";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { change, cn, formatDuration } from "@/lib/utils";

export function KpiCard({
  label,
  value,
  previous,
  format = "number",
  delay = 0,
  className,
}: {
  label: string;
  value: number;
  previous?: number;
  format?: "number" | "duration" | "percent";
  delay?: number;
  className?: string;
}) {
  const delta = previous === undefined ? null : change(value, previous);
  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader className="pb-2">
        <CardTitle className="text-[0.7rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex items-end justify-between gap-3">
        <div className="font-ui text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">
          {format === "duration" ? (
            formatDuration(value)
          ) : format === "percent" ? (
            <>
              <NumberTicker value={value * 100} decimalPlaces={0} delay={delay} />%
            </>
          ) : (
            <NumberTicker value={value} delay={delay} />
          )}
        </div>
        {delta !== undefined && delta !== null && <ChangePill value={delta} />}
        {previous !== undefined && delta === null && <ChangePill value={null} />}
      </CardContent>
    </Card>
  );
}
