import { useEffect, useState } from "react";

import { DashboardSkeleton } from "@/components/loading-skeleton";
import { useSpotlight } from "@/hooks/use-spotlight";
import { api, ApiError, type MeResponse } from "@/lib/api";
import { useRoute } from "@/lib/router";
import { AppDetailPage } from "@/pages/app-detail";
import { NoAccessPage } from "@/pages/no-access";
import { OverviewPage } from "@/pages/overview";
import { SignInPage } from "@/pages/sign-in";

function previewMode(): "sign-in" | "no-access" | null {
  // `npm run dev` builds with --mode development then serves via wrangler, so use MODE
  // (import.meta.env.DEV is false after any `vite build`).
  if (import.meta.env.MODE !== "development") return null;
  const v = new URL(window.location.href).searchParams.get("preview");
  return v === "sign-in" || v === "no-access" ? v : null;
}

export function App() {
  const route = useRoute();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const preview = previewMode();
  const errorParam = new URL(window.location.href).searchParams.get("error");
  useSpotlight();

  useEffect(() => {
    const ac = new AbortController();
    api
      .me(ac.signal)
      .then(setMe)
      .catch((e: unknown) => {
        if (ac.signal.aborted) return;
        setBootError(e instanceof ApiError ? e.code : "server_error");
      });
    return () => ac.abort();
  }, []);

  if (bootError) {
    return (
      <div className="grid min-h-dvh place-items-center px-4">
        <p
          className="card-surface max-w-md border-[color-mix(in_srgb,var(--warn)_35%,var(--border))] px-5 py-4 text-sm text-warn"
          role="alert"
        >
          Could not reach the analytics API ({bootError}).
        </p>
      </div>
    );
  }

  if (!me) return <DashboardSkeleton />;

  if (preview === "sign-in") {
    return (
      <SignInPage
        me={{ ...me, signedIn: false, allowed: false, ssoConfigured: true }}
        error={errorParam}
      />
    );
  }
  if (preview === "no-access") {
    return (
      <NoAccessPage
        me={{
          ...me,
          signedIn: true,
          allowed: false,
          email: me.email ?? "you@lifesmartfinance.com",
        }}
      />
    );
  }

  if (!me.signedIn) return <SignInPage me={me} error={errorParam} />;
  if (!me.allowed) return <NoAccessPage me={me} />;

  if (route.name === "app" && route.appId) {
    return <AppDetailPage me={me} route={route} />;
  }
  return <OverviewPage me={me} route={route} />;
}
