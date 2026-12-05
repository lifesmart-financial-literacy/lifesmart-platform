import { LogOut, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

import { BlurFade } from "@/components/magicui/blur-fade";
import { RangeToggle } from "@/components/range-toggle";
import { SourceBadges } from "@/components/source-badges";
import { Button } from "@/components/ui/button";
import type { MeResponse, Sources } from "@/lib/api";
import type { Route } from "@/lib/router";
import { href, navigate } from "@/lib/router";
import { formatTime } from "@/lib/utils";

export function Shell({
  me,
  route,
  title,
  subtitle,
  sources,
  generatedAt,
  onRefresh,
  refreshing,
  children,
  showRange = true,
  backHref,
  onShowTour,
}: {
  me: MeResponse;
  route: Route;
  title: string;
  subtitle?: string;
  sources?: Sources;
  generatedAt?: string;
  onRefresh?: () => void;
  refreshing?: boolean;
  children: ReactNode;
  showRange?: boolean;
  backHref?: string;
  onShowTour?: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-4 pb-[calc(28px+var(--safe-bottom))] pt-[calc(12px+var(--safe-top))] sm:px-6">
      <header className="flex flex-wrap items-center gap-3">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate(href({ name: "overview" }, route));
          }}
          className="inline-flex items-baseline gap-2 font-display text-lg tracking-tight text-foreground no-underline"
        >
          <img
            src="/lifesmart-mark.png"
            alt=""
            width={22}
            height={22}
            className="self-center object-contain"
          />
          LifeSmart
          <span className="font-ui text-[0.7rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
            Analytics
          </span>
        </a>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {me.name && (
            <span className="hidden text-sm text-muted-foreground sm:inline" title={me.email}>
              {me.name}
            </span>
          )}
          <form method="post" action="/api/auth/logout">
            <Button type="submit" variant="ghost" size="sm" className="gap-1.5">
              <LogOut className="size-4" aria-hidden />
              Sign out
            </Button>
          </form>
        </div>
      </header>

      <BlurFade delay={0.02} className="mt-6 flex flex-col gap-4 sm:mt-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            {backHref && (
              <a
                href={backHref}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(backHref);
                }}
                className="mb-1 inline-flex text-sm font-ui font-bold text-link no-underline hover:underline"
              >
                ← All apps
              </a>
            )}
            <h1 className="font-ui text-[clamp(1.35rem,1.1rem+0.9vw,1.85rem)] font-bold tracking-tight">
              {title}
            </h1>
            {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {showRange && (
              <div data-tour="range">
                <RangeToggle route={route} />
              </div>
            )}
            {onShowTour && (
              <Button type="button" variant="ghost" size="sm" onClick={onShowTour}>
                Tour
              </Button>
            )}
            {onRefresh && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onRefresh}
                disabled={refreshing}
                aria-busy={refreshing}
              >
                <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden />
                Refresh
              </Button>
            )}
          </div>
        </div>
        {(sources || generatedAt) && (
          <div data-tour="sources" className="flex flex-wrap items-center gap-3">
            {sources && <SourceBadges sources={sources} />}
            {generatedAt && (
              <span className="text-xs text-muted-foreground">
                Updated {formatTime(generatedAt)}
              </span>
            )}
          </div>
        )}
      </BlurFade>

      <main className="mt-6 flex flex-1 flex-col gap-6">{children}</main>

      <footer className="mt-10 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-4 text-xs text-muted-foreground">
        <span>{me.version}</span>
        <span aria-hidden>·</span>
        <span className="capitalize">{me.env}</span>
        <span aria-hidden>·</span>
        <span>Staff only · aggregates, no personal data</span>
      </footer>
    </div>
  );
}
