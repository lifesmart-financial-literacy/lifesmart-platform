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
import { formatDay, formatNumber } from "@/lib/utils";

export function TrendChart({ data, showCf = true }: { data: TrendPoint[]; showCf?: boolean }) {
  return (
    <div className="h-64 w-full sm:h-72">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="gaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-ga)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--chart-ga)" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="cfFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-cf)" stopOpacity={0.25} />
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
              background: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: 12,
              color: "var(--foreground)",
              boxShadow: "var(--shadow-card)",
            }}
            labelFormatter={(label) => formatDay(String(label))}
            formatter={(value, name) => [formatNumber(Number(value ?? 0)), String(name)]}
          />
          <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8, color: "var(--foreground)" }} />
          <Area
            type="monotone"
            dataKey="visitors"
            name="GA4 visitors"
            stroke="var(--chart-ga)"
            fill="url(#gaFill)"
            strokeWidth={2}
            isAnimationActive
            animationDuration={720}
          />
          {showCf && (
            <Area
              type="monotone"
              dataKey="cfVisits"
              name="CF visits"
              stroke="var(--chart-cf)"
              fill="url(#cfFill)"
              strokeWidth={2}
              isAnimationActive
              animationDuration={720}
            />
          )}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
