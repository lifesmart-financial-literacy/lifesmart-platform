import type { Insight } from "@/lib/insights";
import type { Route } from "@/lib/router";
import { href, navigate } from "@/lib/router";
import { cn } from "@/lib/utils";

const TONE: Record<Insight["tone"], string> = {
  up: "border-ok/30",
  down: "border-warn/30",
  warn: "border-warn/40 bg-warn-bg",
};

export function InsightsStrip({ insights, route }: { insights: Insight[]; route: Route }) {
  if (!insights.length) {
    return (
      <p data-tour="insights" className="tile px-4 py-3 text-sm text-muted-foreground">
        Nothing unusual in this range.
      </p>
    );
  }

  return (
    <div data-tour="insights" className="ls-stagger grid gap-3 sm:grid-cols-3">
      {insights.map((insight) => {
        const className = cn("card-surface block p-4 text-sm leading-relaxed", TONE[insight.tone]);
        if (!insight.appId) {
          return (
            <p key={insight.id} className={className}>
              <span className="relative z-[1]">{insight.text}</span>
            </p>
          );
        }
        const to = href({ name: "app", appId: insight.appId }, route);
        return (
          <a
            key={insight.id}
            href={to}
            onClick={(e) => {
              e.preventDefault();
              navigate(to);
            }}
            className={cn(className, "card-interactive text-inherit no-underline")}
          >
            <span className="relative z-[1]">{insight.text}</span>
          </a>
        );
      })}
    </div>
  );
}
