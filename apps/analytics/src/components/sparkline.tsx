import { cn } from "@/lib/utils";

/** Tiny SVG sparkline. Paths only - no layout animation. */
export function Sparkline({
  values,
  color = "var(--chart-ga)",
  className,
}: {
  values: number[];
  color?: string;
  className?: string;
}) {
  const w = 96;
  const h = 28;
  if (!values.length) return <div className={cn("h-7 w-24", className)} />;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(max - min, 1);
  const points = values
    .map((v, i) => {
      const x = values.length === 1 ? w / 2 : (i / (values.length - 1)) * w;
      const y = h - ((v - min) / span) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className={cn("h-7 w-24 overflow-visible", className)}
      aria-hidden
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}
