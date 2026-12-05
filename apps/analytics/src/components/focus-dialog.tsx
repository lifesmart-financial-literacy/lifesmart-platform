import { useEffect, useState } from "react";

import { Sparkline } from "@/components/sparkline";
import { Button } from "@/components/ui/button";
import { api, ApiError, type FocusResponse } from "@/lib/api";
import { eventLabel, formatDay, formatNumber } from "@/lib/utils";

export function FocusDialog({
  appId,
  range,
  kind,
  focusKey,
  onClose,
}: {
  appId: string;
  range: number;
  kind: "page" | "event";
  focusKey: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<FocusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    setData(null);
    setError(null);
    api
      .focus(appId, range, kind, focusKey, ac.signal)
      .then(setData)
      .catch((e: unknown) => {
        if (ac.signal.aborted) return;
        setError(e instanceof ApiError ? e.code : "server_error");
      });
    return () => ac.abort();
  }, [appId, range, kind, focusKey]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const title = kind === "page" ? focusKey : eventLabel(focusKey);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
      <button
        type="button"
        className="absolute inset-0 bg-foreground/40"
        aria-label="Close"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="focus-title"
        className="relative z-10 max-h-[85dvh] w-full max-w-lg overflow-auto rounded-lg border bg-card p-5 shadow-card"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[0.7rem] font-ui font-bold uppercase tracking-[0.08em] text-muted-foreground">
              {kind === "page" ? "Page" : "Event"}
            </p>
            <h2
              id="focus-title"
              className="mt-1 break-all font-ui text-lg font-bold tracking-tight"
            >
              {title}
            </h2>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>

        {error && (
          <p className="mt-4 text-sm text-warn" role="alert">
            Could not load this closer look ({error}).
          </p>
        )}
        {!data && !error && (
          <div className="shimmer mt-4 h-24 rounded-md bg-muted" aria-busy="true" />
        )}
        {data && (
          <div className="mt-4 grid gap-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[0.7rem] font-ui font-bold uppercase tracking-[0.08em] text-muted-foreground">
                  {kind === "page" ? "Views" : "Count"}
                </p>
                <p className="font-ui text-2xl font-bold tabular-nums">
                  {formatNumber(data.total)}
                </p>
              </div>
              <Sparkline values={data.trend.map((point) => point.count)} className="h-10 w-36" />
            </div>
            <p className="text-xs text-muted-foreground">
              {formatDay(data.from)} – {formatDay(data.to)}
            </p>
            <div>
              <h3 className="mb-2 font-ui text-sm font-bold">
                {kind === "page" ? "Events on this page" : "Pages where this fired"}
              </h3>
              {data.related.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing else in this range.</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {data.related.map((row) => (
                    <li key={row.name} className="flex items-baseline justify-between gap-3">
                      <span
                        className={kind === "event" ? "truncate font-mono text-xs" : "truncate"}
                      >
                        {kind === "page" ? eventLabel(row.name) : row.name}
                      </span>
                      <span className="tabular-nums font-ui font-bold">
                        {formatNumber(row.count)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
