import { BlurFade } from "@/components/magicui/blur-fade";
import { Button } from "@/components/ui/button";
import type { MeResponse } from "@/lib/api";

export function NoAccessPage({ me }: { me: MeResponse }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center px-4 py-[calc(24px+var(--safe-top))] pb-[calc(28px+var(--safe-bottom))]">
      <BlurFade>
        <div className="mb-6 inline-flex items-baseline gap-2 font-display text-2xl tracking-tight">
          <img
            src="/lifesmart-mark.png"
            alt=""
            width={28}
            height={28}
            className="self-center object-contain"
          />
          LifeSmart
        </div>
        <div className="rounded-lg border bg-card p-6 shadow-card sm:p-8">
          <p className="font-ui text-xs font-bold uppercase tracking-[0.14em] text-amber">
            No access
          </p>
          <h1 className="mt-2 font-ui text-2xl font-bold tracking-tight">
            Analytics is limited to leadership
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Signed in as <strong className="text-foreground">{me.email ?? me.name}</strong>. You
            need the <code className="font-mono text-xs">analytics.view</code> permission (Admin or
            Leadership by default). Ask an Accounts admin if you should have it.
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <Button asChild variant="outline" className="w-full sm:w-auto">
              <a href="https://accounts.lifesmartfinance.com">Open Accounts</a>
            </Button>
            <form method="post" action="/api/auth/logout" className="w-full sm:w-auto">
              <Button type="submit" variant="ghost" className="w-full">
                Sign out
              </Button>
            </form>
          </div>
        </div>
      </BlurFade>
    </div>
  );
}
