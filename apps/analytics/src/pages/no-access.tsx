import { AuthLayout } from "@/components/auth-layout";
import { BlurFade } from "@/components/magicui/blur-fade";
import { Button } from "@/components/ui/button";
import type { MeResponse } from "@/lib/api";

export function NoAccessPage({ me }: { me: MeResponse }) {
  return (
    <AuthLayout me={me}>
      <BlurFade>
        <div className="auth-card spotlight">
          <p className="font-ui text-xs font-bold uppercase tracking-[0.14em] text-warn">
            No access
          </p>
          <h1 className="mt-2 font-ui text-[clamp(1.5rem,1.25rem+0.7vw,1.9rem)] font-bold leading-tight tracking-tight">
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
    </AuthLayout>
  );
}
