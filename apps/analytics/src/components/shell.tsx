import { LogOut, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

import { BlurFade } from "@/components/magicui/blur-fade";
import { RangeToggle } from "@/components/range-toggle";
import { SourceBadges } from "@/components/source-badges";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/wordmark";
import type { MeResponse, Sources } from "@/lib/api";
import type { Route } from "@/lib/router";
import { navigate } from "@/lib/router";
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
    <div className="flex min-h-dvh flex-col">
      <header data-vt="header" className="topbar" style={{ paddingTop: "var(--safe-top)" }}>
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-2 px-4 py-2 sm:px-6">
          <Wordmark route={route} />
          <div className="ml-auto flex items-center gap-1.5">
            {me.name && (
              <span
                className="hidden max-w-48 truncate text-sm text-muted-foreground sm:inline"
                title={me.email}
              >
                {me.name}
              </span>
            )}
            <ThemeToggle />
            <form method="post" action="/api/auth/logout">
              <Button
                type="submit"
                variant="ghost"
                size="sm"
                className="gap-1.5"
                aria-label="Sign out"
              >
                <LogOut aria-hidden />
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            </form>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pb-[calc(28px+var(--safe-bottom))] pt-6 sm:px-6 sm:pt-8">
        <BlurFade delay={0.02} className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              {backHref && (
                <a
                  href={backHref}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(backHref);
                  }}
                  className="group mb-1.5 inline-flex items-center gap-1 text-sm font-ui font-bold text-link no-underline hover:underline"
                >
                  <span
                    aria-hidden
                    className="transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-x-0.5"
                  >
                    ←
                  </span>
                  All apps
                </a>
              )}
              <h1 className="font-ui text-[clamp(1.6rem,1.3rem+1.1vw,2.125rem)] font-bold leading-tight tracking-tight">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-1.5 max-w-[60ch] text-sm text-muted-foreground">{subtitle}</p>
              )}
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
                  <RefreshCw
                    className={`size-4 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`}
                    aria-hidden
                  />
                  Refresh
                </Button>
              )}
            </div>
          </div>
          {(sources || generatedAt) && (
            <div data-tour="sources" className="flex flex-wrap items-center gap-2">
              {sources && <SourceBadges sources={sources} />}
              {generatedAt && (
                <span className="text-xs text-muted-foreground">
                  Updated {formatTime(generatedAt)}
                </span>
              )}
            </div>
          )}
        </BlurFade>

        <main data-vt="main" className="mt-6 flex flex-1 flex-col gap-5 sm:gap-6">
          {children}
        </main>

        <footer className="mt-10 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-4 text-xs text-muted-foreground">
          <span>{me.version}</span>
          <span aria-hidden>·</span>
          <span className="capitalize">{me.env}</span>
          <span aria-hidden>·</span>
          <span>Staff only · aggregates, no personal data</span>
        </footer>
      </div>
    </div>
  );
}
