import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";

export const TOUR_KEY = "ls-analytics-tour-v1";

const STEPS = [
  {
    id: "range",
    title: "Date range",
    body: "Choose 7, 28, or 90 days. The whole page uses that period, compared with the one before it.",
  },
  {
    id: "insights",
    title: "What changed",
    body: "This calls out the biggest moves, a source that failed to load, or a jump in enquiries. A line that names an app opens that app.",
  },
  {
    id: "apps",
    title: "Apps",
    body: "Each card is one app in the suite. Open a card to leave this page.",
  },
  {
    id: "export",
    title: "Export for AI",
    body: "This copies a brief you can paste into Claude. You choose the period and which apps.",
  },
  {
    id: "sources",
    title: "Where the numbers come from",
    body: "These badges show whether each source loaded. Open an app for pages, events, and where people came from.",
  },
] as const;

export function tourSeen(): boolean {
  try {
    return localStorage.getItem(TOUR_KEY) === "done";
  } catch {
    return true;
  }
}

export function markTourSeen(): void {
  try {
    localStorage.setItem(TOUR_KEY, "done");
  } catch {
    /* private mode */
  }
}

export function Tour({ onClose }: { onClose: () => void }) {
  const reduced = usePrefersReducedMotion();
  const [step, setStep] = useState(0);
  const [box, setBox] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const current = STEPS[step]!;

  useLayoutEffect(() => {
    const place = () => {
      const el = document.querySelector(`[data-tour="${current.id}"]`);
      if (!el) {
        setBox(null);
        return;
      }
      el.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      const rect = el.getBoundingClientRect();
      const pad = 6;
      setBox({
        top: Math.max(8, rect.top - pad),
        left: Math.max(8, rect.left - pad),
        width: rect.width + pad * 2,
        height: rect.height + pad * 2,
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [current.id, reduced]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const cardTop = box
    ? Math.min(box.top + box.height + 12, window.innerHeight - 200)
    : Math.max(24, window.innerHeight / 2 - 80);
  const cardLeft = box ? Math.min(Math.max(12, box.left), window.innerWidth - 332) : 16;
  const last = step === STEPS.length - 1;

  return createPortal(
    <div className="fixed inset-0 z-50">
      <div
        className="pointer-events-none fixed rounded-md ring-2 ring-primary"
        style={
          box
            ? {
                top: box.top,
                left: box.left,
                width: box.width,
                height: box.height,
                boxShadow: "0 0 0 9999px var(--backdrop)",
              }
            : {
                inset: 0,
                boxShadow: "0 0 0 9999px var(--backdrop)",
              }
        }
      />
      <div
        key={step}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        className="dialog-panel fixed z-10 w-[20rem] max-w-[calc(100vw-1.5rem)] rounded-lg p-4"
        style={{ top: cardTop, left: cardLeft }}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[0.7rem] font-ui font-bold uppercase tracking-[0.1em] text-muted-foreground">
            {step + 1} of {STEPS.length}
          </p>
          <div className="flex gap-1" aria-hidden>
            {STEPS.map((item, index) => (
              <span
                key={item.id}
                className={`h-1 w-4 rounded-full transition-colors duration-[180ms] ${
                  index === step ? "bg-primary" : "bg-muted"
                }`}
              />
            ))}
          </div>
        </div>
        <h2 id="tour-title" className="mt-1 font-ui text-base font-bold tracking-tight">
          {current.title}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">{current.body}</p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Skip
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (last) onClose();
              else setStep((n) => n + 1);
            }}
          >
            {last ? "Done" : "Next"}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
