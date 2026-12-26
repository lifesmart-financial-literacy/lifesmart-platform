import { Check, Copy, Download, X } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { api, ApiError, type MeResponse, type OverviewResponse } from "@/lib/api";
import {
  buildAiExport,
  defaultSelection,
  selectionIsEmpty,
  type AiExportSelection,
} from "@/lib/ai-export";
import type { Route } from "@/lib/router";
import { cn } from "@/lib/utils";

const RANGES: Route["range"][] = [7, 28, 90];

export function ExportWizard({
  me,
  apps,
  initialRange,
  onClose,
}: {
  me: MeResponse;
  apps: { id: string; name: string }[];
  initialRange: Route["range"];
  onClose: () => void;
}) {
  const titleId = useId();
  const [range, setRange] = useState<Route["range"]>(initialRange);
  const [selection, setSelection] = useState<AiExportSelection>(() =>
    defaultSelection(apps.map((app) => app.id)),
  );
  const [phase, setPhase] = useState<"choose" | "ready">("choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brief, setBrief] = useState("");
  const [copied, setCopied] = useState(false);

  const allOn = useMemo(() => {
    const everyApp = apps.every((app) => selection.appIds.includes(app.id));
    return selection.overview && selection.enquiries && selection.appApis && everyApp;
  }, [apps, selection]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function toggleApp(id: string) {
    setSelection((current) => {
      const has = current.appIds.includes(id);
      return {
        ...current,
        appIds: has ? current.appIds.filter((item) => item !== id) : [...current.appIds, id],
      };
    });
  }

  function setAll(on: boolean) {
    setSelection(
      on
        ? defaultSelection(apps.map((app) => app.id))
        : { overview: false, enquiries: false, appApis: false, appIds: [] },
    );
  }

  async function build() {
    setBusy(true);
    setError(null);
    try {
      const needOverview = selection.overview || selection.enquiries || selection.appApis;
      const overview: OverviewResponse | null = needOverview
        ? await api.overview(range, true)
        : null;
      const details = await Promise.all(selection.appIds.map((id) => api.app(id, range, true)));
      const text = buildAiExport({
        preparedFor: { name: me.name, email: me.email },
        overview,
        details,
        selection,
      });
      setBrief(text);
      setPhase("ready");
    } catch (e) {
      setError(e instanceof ApiError ? e.code : "server_error");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(brief);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("copy_failed");
    }
  }

  function download() {
    const blob = new Blob([brief], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `lifesmart-analytics-${range}d.md`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return createPortal(
    <div className="backdrop-layer ls-fade-in fixed inset-0 z-50 grid place-items-end p-0 sm:place-items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="dialog-panel dialog-sheet relative z-10 flex max-h-[100dvh] w-full max-w-2xl flex-col overflow-hidden sm:max-h-[min(860px,92dvh)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div>
            <h2 id={titleId} className="font-ui text-xl font-bold tracking-tight">
              Export for AI
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              A note Claude can read. Instructions come first, then the numbers you tick.
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X aria-hidden />
          </Button>
        </div>

        {phase === "choose" ? (
          <div key="choose" className="ls-page-enter flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
              <fieldset>
                <legend className="font-ui text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  Period
                </legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {RANGES.map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={range === value}
                      onClick={() => setRange(value)}
                      className={cn(
                        "min-h-10 rounded-full border px-4 text-sm font-ui font-bold transition-[transform,background-color,border-color,color,box-shadow] duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] motion-reduce:transform-none",
                        range === value
                          ? "border-transparent bg-primary text-primary-foreground shadow-card"
                          : "glass-button border-border-strong bg-card text-foreground hover:bg-accent",
                      )}
                    >
                      {value} days
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="font-ui text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  Suite
                </legend>
                <CheckRow
                  checked={selection.overview}
                  label="Suite overview"
                  hint="Totals, daily trend, and a comparison of every app"
                  onChange={(checked) =>
                    setSelection((current) => ({ ...current, overview: checked }))
                  }
                />
                <CheckRow
                  checked={selection.enquiries}
                  label="Marketing enquiries"
                  hint="Quote, sign-up, and organisation totals. No names or messages"
                  onChange={(checked) =>
                    setSelection((current) => ({ ...current, enquiries: checked }))
                  }
                />
                <CheckRow
                  checked={selection.appApis}
                  label="First-party app metrics"
                  hint="Each app's own summary, when a key is set"
                  onChange={(checked) =>
                    setSelection((current) => ({ ...current, appApis: checked }))
                  }
                />
              </fieldset>

              <fieldset className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <legend className="font-ui text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    App detail
                  </legend>
                  <button
                    type="button"
                    className="text-sm font-ui font-bold text-link hover:underline"
                    onClick={() => setAll(!allOn)}
                  >
                    {allOn ? "Clear all" : "Select all"}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Pages, events, conversions, and that app's enquiries.
                </p>
                {apps.map((app) => (
                  <CheckRow
                    key={app.id}
                    checked={selection.appIds.includes(app.id)}
                    label={app.name}
                    onChange={() => toggleApp(app.id)}
                  />
                ))}
              </fieldset>

              {error && (
                <p
                  className="rounded-md border border-warn/30 bg-warn-bg px-3 py-2 text-sm text-warn"
                  role="alert"
                >
                  Could not build the export ({error}).
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2 border-t border-border px-5 py-4 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="button" onClick={build} disabled={busy || selectionIsEmpty(selection)}>
                {busy ? "Building…" : "Build export"}
              </Button>
            </div>
          </div>
        ) : (
          <div key="ready" className="ls-page-enter flex min-h-0 flex-1 flex-col">
            <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap bg-muted px-5 py-4 font-mono text-xs leading-relaxed text-foreground">
              {brief}
            </pre>
            {error && (
              <p className="px-5 py-2 text-sm text-warn" role="alert">
                Could not copy. Select the text above instead.
              </p>
            )}
            <div className="flex flex-col gap-2 border-t border-border px-5 py-4 sm:flex-row sm:justify-between">
              <Button type="button" variant="ghost" onClick={() => setPhase("choose")}>
                Change selection
              </Button>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button type="button" variant="outline" onClick={download} className="gap-1.5">
                  <Download aria-hidden />
                  Download
                </Button>
                <Button type="button" onClick={copy} className="gap-1.5">
                  {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                  {copied ? "Copied" : "Copy for Claude"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function CheckRow({
  checked,
  label,
  hint,
  onChange,
}: {
  checked: boolean;
  label: string;
  hint?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={cn(
        "tile flex cursor-pointer items-start gap-3 px-3 py-2.5",
        checked && "border-border-strong bg-card",
      )}
    >
      <input
        type="checkbox"
        className="mt-1 size-4 accent-primary"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <span className="block text-sm font-ui font-bold">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}
