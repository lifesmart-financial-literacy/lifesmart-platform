import { useEffect, useState } from "react";

import { AppMark } from "@/components/app-mark";
import { ChangePill } from "@/components/change-pill";
import { ExportWizard } from "@/components/export-wizard";
import { InsightsStrip } from "@/components/insights-strip";
import { KpiCard } from "@/components/kpi-card";
import { BlurFade } from "@/components/magicui/blur-fade";
import { NumberTicker } from "@/components/magicui/number-ticker";
import { Shell } from "@/components/shell";
import { Sparkline } from "@/components/sparkline";
import { SpotlightCard } from "@/components/spotlight-card";
import { Tour, markTourSeen, tourSeen } from "@/components/tour";
import { TrendChart } from "@/components/trend-chart";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError, type MeResponse, type OverviewResponse } from "@/lib/api";
import { selectInsights } from "@/lib/insights";
import type { Route } from "@/lib/router";
import { href, navigate } from "@/lib/router";
import { change, formatDay, formatNumber } from "@/lib/utils";

export function OverviewPage({ me, route }: { me: MeResponse; route: Route }) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    setData(null);
    setError(null);
    api
      .overview(route.range, false, ac.signal)
      .then(setData)
      .catch((e: unknown) => {
        if (ac.signal.aborted) return;
        setError(e instanceof ApiError ? e.code : "server_error");
      });
    return () => ac.abort();
  }, [route.range]);

  useEffect(() => {
    if (data && !tourSeen()) setTourOpen(true);
  }, [data]);

  function closeTour() {
    markTourSeen();
    setTourOpen(false);
  }

  async function refresh() {
    setRefreshing(true);
    try {
      setData(await api.overview(route.range, true));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.code : "server_error");
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <Shell
      me={me}
      route={route}
      title="All apps"
      subtitle={
        data
          ? `${formatDay(data.from)} – ${formatDay(data.to)}`
          : `Last ${route.range} days across the LifeSmart suite`
      }
      sources={data?.sources}
      generatedAt={data?.generatedAt}
      onRefresh={refresh}
      refreshing={refreshing}
      onShowTour={() => setTourOpen(true)}
    >
      {tourOpen && <Tour onClose={closeTour} />}
      {error && (
        <p
          className="rounded-md border border-warn/30 bg-warn-bg px-3 py-2 text-sm text-warn"
          role="alert"
        >
          Could not load overview ({error}).
        </p>
      )}

      {!data && !error && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-lg" />
          ))}
        </div>
      )}

      {data && (
        <>
          <BlurFade delay={0.02}>
            <div
              data-tour="export"
              className="card-surface flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-ui text-base font-bold tracking-tight">Export for AI</p>
                <p className="mt-1 max-w-xl text-sm text-muted-foreground">
                  Copy the numbers into Claude. Pick a period and which apps, then copy a brief that
                  starts with instructions.
                </p>
              </div>
              <Button type="button" size="lg" onClick={() => setExportOpen(true)}>
                Export for AI
              </Button>
            </div>
          </BlurFade>
          {exportOpen && (
            <ExportWizard
              me={me}
              apps={data.apps.map((app) => ({ id: app.id, name: app.name }))}
              initialRange={route.range}
              onClose={() => setExportOpen(false)}
            />
          )}
          <BlurFade delay={0.04}>
            <InsightsStrip insights={selectInsights(data)} route={route} />
          </BlurFade>

          <BlurFade delay={0.05}>
            <div className="ls-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard
                label="GA4 visitors"
                value={data.current.visitors}
                previous={data.previous.visitors}
                delay={0.05}
              />
              <KpiCard
                label="Sessions"
                value={data.current.sessions}
                previous={data.previous.sessions}
                delay={0.08}
              />
              <KpiCard
                label="Page views"
                value={data.current.pageViews}
                previous={data.previous.pageViews}
                delay={0.11}
              />
              <KpiCard
                label="CF visits"
                value={data.current.cfVisits}
                previous={data.previous.cfVisits}
                delay={0.14}
              />
            </div>
          </BlurFade>

          <BlurFade delay={0.1}>
            <Card>
              <CardHeader>
                <CardTitle>Traffic trend</CardTitle>
                <CardDescription>Daily GA4 visitors and Cloudflare visits</CardDescription>
              </CardHeader>
              <CardContent>
                <TrendChart data={data.trend} />
              </CardContent>
            </Card>
          </BlurFade>

          {data.enquiries && (
            <BlurFade delay={0.12}>
              <Card>
                <CardHeader>
                  <CardTitle>Marketing enquiries</CardTitle>
                  <CardDescription>
                    Aggregates from the marketing site form - no personal details
                  </CardDescription>
                </CardHeader>
                <CardContent className="ls-stagger grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <EnquiryStat
                    label="Total"
                    value={data.enquiries.total}
                    previous={data.enquiries.previous}
                  />
                  <EnquiryStat label="Quotes" value={data.enquiries.quote} />
                  <EnquiryStat label="Sign-ups" value={data.enquiries.signup} />
                  <EnquiryStat
                    label="By org"
                    value={
                      data.enquiries.byOrg.school +
                      data.enquiries.byOrg.business +
                      data.enquiries.byOrg.charity
                    }
                    detail={`${data.enquiries.byOrg.school} school · ${data.enquiries.byOrg.business} business · ${data.enquiries.byOrg.charity} charity`}
                  />
                </CardContent>
              </Card>
            </BlurFade>
          )}

          {data.appApis && data.appApis.length > 0 && (
            <BlurFade delay={0.13}>
              <Card>
                <CardHeader>
                  <CardTitle>App APIs</CardTitle>
                  <CardDescription>
                    First-party `/api/analytics/v1/summary` per app. Missing keys and failures stay
                    soft - the rest of the dashboard still loads.
                  </CardDescription>
                </CardHeader>
                <CardContent className="ls-stagger grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {data.appApis.map((row) => {
                    const highlight =
                      row.metrics?.users_total ??
                      row.metrics?.users_created ??
                      row.metrics?.sessions_created ??
                      row.metrics?.sessions ??
                      row.metrics?.page_views;
                    return (
                      <div key={row.app} className="tile p-3" data-status={row.status}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-ui font-bold tracking-tight">{row.name}</p>
                            <p className="truncate text-xs text-muted-foreground">{row.app}</p>
                          </div>
                          <span
                            className={
                              row.status === "ok"
                                ? "text-xs text-ok"
                                : row.status === "missing_key"
                                  ? "text-xs text-muted-foreground"
                                  : "text-xs text-warn"
                            }
                          >
                            {row.status}
                          </span>
                        </div>
                        {row.status === "ok" && highlight !== undefined ? (
                          <p className="mt-2 font-ui text-lg font-bold tabular-nums">
                            {formatNumber(highlight)}
                          </p>
                        ) : (
                          <p className="mt-2 text-xs text-muted-foreground">
                            {row.message || "No first-party metrics yet"}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </BlurFade>
          )}

          <section aria-labelledby="apps-heading">
            <BlurFade delay={0.14}>
              <div data-tour="apps" className="mb-3 flex items-end justify-between gap-3">
                <h2 id="apps-heading" className="font-ui text-lg font-bold tracking-tight">
                  Apps
                </h2>
                <p className="text-sm text-muted-foreground">{data.apps.length} surfaces</p>
              </div>
            </BlurFade>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {data.apps.map((app, i) => {
                const visitors = app.hasGa4 ? app.current.visitors : app.current.cfVisits;
                const prev = app.hasGa4 ? app.previous.visitors : app.previous.cfVisits;
                const to = href({ name: "app", appId: app.id }, route);
                return (
                  <BlurFade key={app.id} delay={0.04 + Math.min(i, 8) * 0.04}>
                    <a
                      href={to}
                      onClick={(e) => {
                        e.preventDefault();
                        navigate(to);
                      }}
                      className="block h-full text-inherit no-underline"
                    >
                      <SpotlightCard className="h-full">
                        <div className="flex h-full flex-col gap-4 p-5">
                          <div className="flex items-start gap-3">
                            <AppMark name={app.name} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <h3 className="truncate font-ui font-bold tracking-tight">
                                    {app.name}
                                  </h3>
                                  <p className="truncate text-xs text-muted-foreground">
                                    {app.tagline}
                                  </p>
                                </div>
                                <Sparkline
                                  values={app.spark}
                                  className="shrink-0 text-foreground/65"
                                />
                              </div>
                            </div>
                          </div>
                          <div className="mt-auto flex flex-wrap items-end justify-between gap-2">
                            <div>
                              <p className="text-[0.7rem] font-ui font-bold uppercase tracking-[0.1em] text-muted-foreground">
                                {app.hasGa4 ? "Visitors" : "CF visits"}
                              </p>
                              <p className="font-ui text-xl font-bold tabular-nums">
                                <NumberTicker value={visitors} delay={0.05} />
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <ChangePill value={change(visitors, prev)} />
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {formatNumber(app.current.pageViews || app.current.cfPageViews)}{" "}
                                views
                              </span>
                            </div>
                          </div>
                          {app.note && (
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              {app.note}
                            </p>
                          )}
                        </div>
                      </SpotlightCard>
                    </a>
                  </BlurFade>
                );
              })}
            </div>
          </section>
        </>
      )}
    </Shell>
  );
}

function EnquiryStat({
  label,
  value,
  previous,
  detail,
}: {
  label: string;
  value: number;
  previous?: number;
  detail?: string;
}) {
  return (
    <div className="tile p-3">
      <p className="text-[0.7rem] font-ui font-bold uppercase tracking-[0.1em] text-muted-foreground">
        {label}
      </p>
      <div className="mt-1 flex items-center gap-2">
        <p className="font-ui text-xl font-bold tabular-nums">
          <NumberTicker value={value} />
        </p>
        {previous !== undefined && <ChangePill value={change(value, previous)} />}
      </div>
      {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}
