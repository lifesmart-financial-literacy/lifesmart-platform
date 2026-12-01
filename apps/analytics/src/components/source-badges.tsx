import type { Sources } from "@/lib/api";
import { Badge } from "@/components/ui/badge";

const LABEL: Record<keyof Sources, string> = {
  ga4: "GA4",
  cloudflare: "Cloudflare",
  enquiries: "Enquiries",
  appApis: "App APIs",
};

export function SourceBadges({ sources }: { sources: Sources }) {
  const keys: (keyof Sources)[] = ["ga4", "cloudflare", "enquiries", "appApis"];
  const anyDemo = keys.some((k) => sources[k] === "demo");
  const anyError = keys.some((k) => sources[k] === "error");
  return (
    <div className="flex flex-wrap items-center gap-2">
      {anyDemo && <Badge variant="amber">Demo data</Badge>}
      {anyError && <Badge variant="warn">Some sources failed</Badge>}
      {keys.map((k) => {
        const state = sources[k];
        if (state === "off") return null;
        const variant =
          state === "live"
            ? "ok"
            : state === "demo"
              ? "amber"
              : state === "error"
                ? "warn"
                : "muted";
        return (
          <Badge key={k} variant={variant} className="font-normal">
            {LABEL[k]} · {state}
          </Badge>
        );
      })}
    </div>
  );
}
