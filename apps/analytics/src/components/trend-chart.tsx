import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { TrendPoint } from "../../worker/types";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { formatDay, formatNumber } from "@/lib/utils";

export function TrendChart({ data, showCf = true }: { data: TrendPoint[]; showCf?: boolean }) {
  const reduced = usePrefersReducedMotion();
  return (
    <div className="h-64 w-full sm:h-72">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="gaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-ga)" stopOpacity={0.22} />
              <stop offset="100%" stopColor="var(--chart-ga)" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="cfFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-cf)" stopOpacity={0.14} />
              <stop offset="100%" stopColor="var(--chart-cf)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 6" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatDay}
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            minTickGap={28}
          />
          <YAxis
            tickFormatter={(v: number) => formatNumber(v)}
            width={40}
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              background: "var(--pop)",
              border: "1px solid color-mix(in srgb, var(--pop-text) 14%, transparent)",
              borderRadius: 12,
              color: "var(--pop-text)",
              boxShadow: "var(--shadow-lift)",
              fontSize: 12,
              padding: "8px 12px",
            }}
            labelStyle={{
              color: "var(--pop-text)",
              fontWeight: 700,
              fontFamily: "var(--font-ui)",
              marginBottom: 4,
            }}
            itemStyle={{ color: "var(--pop-text)" }}
            labelFormatter={(label) => formatDay(String(label))}
            formatter={(value, name) => [formatNumber(Number(value ?? 0)), String(name)]}
          />
          <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
          <Area
            type="monotone"
            dataKey="visitors"
            name="GA4 visitors"
            stroke="var(--chart-ga)"
            fill="url(#gaFill)"
            strokeWidth={2}
            isAnimationActive={!reduced}
            animationDuration={720}
          />
          {showCf && (
            <Area
              type="monotone"
              dataKey="cfVisits"
              name="CF visits"
              stroke="var(--chart-cf)"
              strokeDasharray="4 4"
              fill="url(#cfFill)"
              strokeWidth={2}
              isAnimationActive={!reduced}
              animationDuration={720}
            />
          )}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
