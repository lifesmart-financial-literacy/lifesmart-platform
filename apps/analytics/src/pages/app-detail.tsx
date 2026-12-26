import { ExternalLink } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";

import { AppMark } from "@/components/app-mark";
import { ChangePill } from "@/components/change-pill";
import { FocusDialog } from "@/components/focus-dialog";
import { KpiCard } from "@/components/kpi-card";
import { BlurFade } from "@/components/magicui/blur-fade";
import { NumberTicker } from "@/components/magicui/number-ticker";
import { Shell } from "@/components/shell";
import { TrendChart } from "@/components/trend-chart";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError, type AppDetailResponse, type MeResponse } from "@/lib/api";
import type { Breakdowns } from "../../worker/types";
import type { Route } from "@/lib/router";
import { href } from "@/lib/router";
import { change, eventLabel, formatDay, formatNumber } from "@/lib/utils";

export function AppDetailPage({ me, route }: { me: MeResponse; route: Route }) {
  const appId = route.appId!;
  const [data, setData] = useState<AppDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [focus, setFocus] = useState<{ kind: "page" | "event"; key: string } | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    setData(null);
    setError(null);
    api
      .app(appId, route.range, false, ac.signal)
      .then(setData)
      .catch((e: unknown) => {
        if (ac.signal.aborted) return;
        setError(e instanceof ApiError ? e.code : "server_error");
      });
    return () => ac.abort();
  }, [appId, route.range]);

  async function refresh() {
    setRefreshing(true);
    try {
      setData(await api.app(appId, route.range, true));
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
      title={data?.app.name ?? "App"}
      subtitle={
        data
          ? `${data.app.tagline} · ${formatDay(data.from)} – ${formatDay(data.to)}`
          : `Last ${route.range} days`
      }
      sources={data?.sources}
      generatedAt={data?.generatedAt}
      onRefresh={refresh}
      refreshing={refreshing}
      backHref={href({ name: "overview" }, route)}
    >
      {error && (
        <p
          className="rounded-md border border-warn/30 bg-warn-bg px-3 py-2 text-sm text-warn"
          role="alert"
        >
          Could not load this app ({error}).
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
          <BlurFade delay={0.04}>
            <div className="flex flex-wrap items-center gap-3">
              <AppMark name={data.app.name} size="sm" />
              <Button asChild variant="outline" size="sm">
                <a href={data.app.url} target="_blank" rel="noreferrer">
                  Open app
                  <ExternalLink className="size-3.5" aria-hidden />
                </a>
              </Button>
              {data.app.note && <p className="text-sm text-muted-foreground">{data.app.note}</p>}
            </div>
          </BlurFade>

          <BlurFade delay={0.06}>
            <div className="ls-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard
                label={data.app.hasGa4 ? "Visitors" : "CF visits"}
                value={data.app.hasGa4 ? data.current.visitors : data.current.cfVisits}
                previous={data.app.hasGa4 ? data.previous.visitors : data.previous.cfVisits}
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
                value={data.current.pageViews || data.current.cfPageViews}
                previous={data.previous.pageViews || data.previous.cfPageViews}
                delay={0.11}
              />
              {data.app.hasGa4 ? (
                <KpiCard
                  label="Engagement"
                  value={data.current.engagementRate}
                  format="percent"
                  delay={0.14}
                />
              ) : (
                <KpiCard
                  label="CF page views"
                  value={data.current.cfPageViews}
                  previous={data.previous.cfPageViews}
                  delay={0.14}
                />
              )}
            </div>
          </BlurFade>

          {data.app.hasGa4 && data.current.avgSessionSeconds > 0 && (
            <BlurFade delay={0.08}>
              <div className="ls-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard
                  label="Avg session"
                  value={data.current.avgSessionSeconds}
                  format="duration"
                />
              </div>
            </BlurFade>
          )}

          <BlurFade delay={0.1}>
            <Card>
              <CardHeader>
                <CardTitle>Traffic trend</CardTitle>
                <CardDescription>Daily visitors over the selected range</CardDescription>
              </CardHeader>
              <CardContent>
                <TrendChart data={data.trend} showCf />
              </CardContent>
            </Card>
          </BlurFade>

          {data.breakdowns && <BreakdownsCard breakdowns={data.breakdowns} />}

          {data.appApi && (
            <BlurFade delay={0.11}>
              <Card>
                <CardHeader>
                  <CardTitle>App API</CardTitle>
                  <CardDescription>
                    First-party `/api/analytics/v1/summary` for this app
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-sm">
                    Status: <span className="font-ui font-bold">{data.appApi.status}</span>
                    {data.appApi.message ? ` - ${data.appApi.message}` : ""}
                  </p>
                  {data.appApi.status === "ok" && data.appApi.metrics && (
                    <dl className="ls-stagger mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {Object.entries(data.appApi.metrics).map(([name, value]) => (
                        <div key={name} className="tile p-3">
                          <dt className="text-[0.7rem] font-ui font-bold uppercase tracking-[0.1em] text-muted-foreground">
                            {name.replace(/_/g, " ")}
                          </dt>
                          <dd className="mt-1 font-ui text-xl font-bold tabular-nums">
                            {formatNumber(value)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </CardContent>
              </Card>
            </BlurFade>
          )}

          {data.conversions.length > 0 && (
            <BlurFade delay={0.12}>
              <Card>
                <CardHeader>
                  <CardTitle>Conversions</CardTitle>
                  <CardDescription>Key events for this app</CardDescription>
                </CardHeader>
                <CardContent className="ls-stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {data.conversions.map((c) => (
                    <div key={c.event} className="tile p-4">
                      <p className="text-sm font-ui font-bold">{c.label}</p>
                      <div className="mt-2 flex items-center gap-2">
                        <p className="font-ui text-2xl font-bold tabular-nums">
                          <NumberTicker value={c.count} />
                        </p>
                        <ChangePill value={change(c.count, c.previous)} />
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </BlurFade>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <BlurFade delay={0.14}>
              <Card className="h-full">
                <CardHeader>
                  <CardTitle>Top pages (GA4)</CardTitle>
                  <CardDescription>Paths after identifier redaction</CardDescription>
                </CardHeader>
                <CardContent>
                  <PathTable
                    rows={data.topPages}
                    empty="No GA4 page data in this range."
                    onOpen={
                      data.app.hasGa4 && data.sources.ga4 !== "error" && data.sources.ga4 !== "off"
                        ? (path) => setFocus({ kind: "page", key: path })
                        : undefined
                    }
                  />
                </CardContent>
              </Card>
            </BlurFade>
            <BlurFade delay={0.16}>
              <Card className="h-full">
                <CardHeader>
                  <CardTitle>Top paths (Cloudflare)</CardTitle>
                  <CardDescription>From Web Analytics RUM</CardDescription>
                </CardHeader>
                <CardContent>
                  <PathTable
                    rows={data.cfTopPaths}
                    empty="No Cloudflare path data in this range."
                  />
                </CardContent>
              </Card>
            </BlurFade>
          </div>

          {data.events.length > 0 && (
            <BlurFade delay={0.18}>
              <Card>
                <CardHeader>
                  <CardTitle>Top events</CardTitle>
                  <CardDescription>GA4 event counts vs the previous period</CardDescription>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="table-rows w-full min-w-[28rem] text-left text-sm">
                    <thead>
                      <tr className="border-b text-xs uppercase tracking-[0.06em] text-muted-foreground">
                        <th className="pb-2 font-ui font-bold">Event</th>
                        <th className="pb-2 text-right font-ui font-bold">Count</th>
                        <th className="pb-2 text-right font-ui font-bold">Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.events.slice(0, 12).map((ev) => (
                        <tr key={ev.name} className="border-b border-border/70 last:border-0">
                          <td className="py-2.5 pr-3">
                            {data.app.hasGa4 &&
                            data.sources.ga4 !== "error" &&
                            data.sources.ga4 !== "off" ? (
                              <button
                                type="button"
                                className="text-left font-ui font-bold text-link hover:underline"
                                onClick={() => setFocus({ kind: "event", key: ev.name })}
                              >
                                {eventLabel(ev.name)}
                              </button>
                            ) : (
                              eventLabel(ev.name)
                            )}
                          </td>
                          <td className="py-2.5 text-right tabular-nums font-ui font-bold">
                            {formatNumber(ev.count)}
                          </td>
                          <td className="py-2.5 text-right">
                            <ChangePill value={change(ev.count, ev.previous)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </BlurFade>
          )}

          {data.enquiries && (
            <BlurFade delay={0.2}>
              <Card>
                <CardHeader>
                  <CardTitle>Marketing enquiries</CardTitle>
                  <CardDescription>Form submissions in this range</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4">
                  <div className="ls-stagger grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <MiniStat
                      label="Total"
                      value={data.enquiries.total}
                      previous={data.enquiries.previous}
                    />
                    <MiniStat label="Quote" value={data.enquiries.quote} />
                    <MiniStat label="Sign-up" value={data.enquiries.signup} />
                    <MiniStat label="Flagged" value={data.enquiries.flagged} />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <h3 className="mb-2 font-ui text-sm font-bold">By organisation</h3>
                      <ul className="divide-y divide-border/70 text-sm">
                        <li className="flex justify-between gap-2 py-1.5 first:pt-0">
                          <span>School</span>
                          <span className="tabular-nums font-ui font-bold">
                            {data.enquiries.byOrg.school}
                          </span>
                        </li>
                        <li className="flex justify-between gap-2 py-1.5">
                          <span>Business</span>
                          <span className="tabular-nums font-ui font-bold">
                            {data.enquiries.byOrg.business}
                          </span>
                        </li>
                        <li className="flex justify-between gap-2 py-1.5 last:pb-0">
                          <span>Charity</span>
                          <span className="tabular-nums font-ui font-bold">
                            {data.enquiries.byOrg.charity}
                          </span>
                        </li>
                      </ul>
                    </div>
                    <div>
                      <h3 className="mb-2 font-ui text-sm font-bold">By status</h3>
                      <ul className="divide-y divide-border/70 text-sm">
                        {(
                          [
                            ["new", data.enquiries.byStatus.new],
                            ["contacted", data.enquiries.byStatus.contacted],
                            ["won", data.enquiries.byStatus.won],
                            ["closed", data.enquiries.byStatus.closed],
                          ] as const
                        ).map(([k, v]) => (
                          <li
                            key={k}
                            className="flex justify-between gap-2 py-1.5 capitalize first:pt-0 last:pb-0"
                          >
                            <span>{k}</span>
                            <span className="tabular-nums font-ui font-bold">{v}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  {data.enquiries.bySource.length > 0 && (
                    <div>
                      <h3 className="mb-2 font-ui text-sm font-bold">Form opened from</h3>
                      <PathTable
                        rows={data.enquiries.bySource.map((s) => ({
                          path: s.path,
                          views: s.count,
                          visitors: s.count,
                        }))}
                        valueLabel="Count"
                      />
                    </div>
                  )}
                </CardContent>
              </Card>
            </BlurFade>
          )}
        </>
      )}
      {focus && (
        <FocusDialog
          appId={appId}
          range={route.range}
          kind={focus.kind}
          focusKey={focus.key}
          onClose={() => setFocus(null)}
        />
      )}
    </Shell>
  );
}

function BreakdownsCard({ breakdowns }: { breakdowns: Breakdowns }) {
  const groups = [
    { title: "Country", hint: "Visitors", rows: breakdowns.country },
    { title: "Device", hint: "Visitors", rows: breakdowns.device },
    { title: "Where they came from", hint: "Sessions", rows: breakdowns.channel },
  ].filter((group) => group.rows.length);
  if (!groups.length) return null;
  return (
    <BlurFade delay={0.11}>
      <div className="ls-stagger grid gap-3 lg:grid-cols-3">
        {groups.map((group) => {
          const max = Math.max(...group.rows.map((row) => row.value), 1);
          return (
            <Card key={group.title}>
              <CardHeader>
                <CardTitle>{group.title}</CardTitle>
                <CardDescription>{group.hint}</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2.5">
                {group.rows.map((row) => (
                  <div key={row.label}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                      <span className="truncate">{row.label}</span>
                      <span className="tabular-nums font-ui font-bold">
                        {formatNumber(row.value)}
                      </span>
                    </div>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{ "--bar": Math.max(0.04, row.value / max) } as CSSProperties}
                      />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </BlurFade>
  );
}

function MiniStat({ label, value, previous }: { label: string; value: number; previous?: number }) {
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
    </div>
  );
}

function PathTable({
  rows,
  empty = "Nothing to show.",
  valueLabel = "Views",
  onOpen,
}: {
  rows: { path: string; views: number; visitors: number }[];
  empty?: string;
  valueLabel?: string;
  onOpen?: (path: string) => void;
}) {
  if (!rows.length) {
    return <p className="tile px-3 py-4 text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <table className="table-rows w-full text-left text-sm">
      <thead>
        <tr className="border-b text-xs uppercase tracking-[0.06em] text-muted-foreground">
          <th className="pb-2 font-ui font-bold">Path</th>
          <th className="pb-2 text-right font-ui font-bold">{valueLabel}</th>
        </tr>
      </thead>
      <tbody>
        {rows.slice(0, 10).map((r) => (
          <tr key={r.path} className="border-b border-border/70 last:border-0">
            <td className="max-w-[14rem] truncate py-2 pr-3 font-mono text-xs sm:max-w-none sm:text-sm">
              {onOpen ? (
                <button
                  type="button"
                  className="max-w-full truncate text-left text-link hover:underline"
                  onClick={() => onOpen(r.path)}
                >
                  {r.path}
                </button>
              ) : (
                r.path
              )}
            </td>
            <td className="py-2 text-right tabular-nums font-ui font-bold">
              {formatNumber(r.views)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
