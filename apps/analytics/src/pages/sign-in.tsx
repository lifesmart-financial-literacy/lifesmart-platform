import { AuthLayout } from "@/components/auth-layout";
import { BlurFade } from "@/components/magicui/blur-fade";
import { Button } from "@/components/ui/button";
import type { MeResponse } from "@/lib/api";

const ERRORS: Record<string, string> = {
  sign_in_cancelled: "Sign-in was cancelled. Try again when you are ready.",
  sign_in_expired: "That sign-in link expired. Start again.",
  sign_in_failed: "We could not complete sign-in. Please try again.",
  email_not_confirmed: "Confirm your LifeSmart email, then try again.",
  sso_not_configured: "Sign-in is not configured in this environment yet.",
  no_access: "Your account does not have access to Analytics.",
};

export function SignInPage({ me, error }: { me: MeResponse; error?: string | null }) {
  const message = error ? (ERRORS[error] ?? "Something went wrong. Please try again.") : null;
  const next =
    typeof window !== "undefined" ? window.location.pathname + window.location.search : "/";

  return (
    <AuthLayout me={me}>
      <BlurFade>
        <div className="auth-card spotlight">
          <p className="font-ui text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
            Analytics
          </p>
          <h1 className="mt-2 font-ui text-[clamp(1.5rem,1.25rem+0.7vw,1.9rem)] font-bold leading-tight tracking-tight">
            See every LifeSmart app in one place
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Visitors, page views, events and marketing enquiries - staff only, aggregates only.
          </p>
          {message && (
            <p
              className="mt-4 rounded-md border border-warn/30 bg-warn-bg px-3 py-2 text-sm text-warn"
              role="alert"
            >
              {message}
            </p>
          )}
          {me.ssoConfigured ? (
            <Button asChild className="mt-6 w-full" size="lg">
              <a href={`/api/auth/login?next=${encodeURIComponent(next)}`}>
                Sign in with LifeSmart
              </a>
            </Button>
          ) : (
            <p className="tile mt-6 px-3 py-3 text-sm text-muted-foreground">
              LifeSmart SSO is not configured here. Local developers can set{" "}
              <code className="font-mono text-xs">AUTH_MODE=dev</code> in{" "}
              <code className="font-mono text-xs">.dev.vars</code>.
            </p>
          )}
        </div>
      </BlurFade>
    </AuthLayout>
  );
}
