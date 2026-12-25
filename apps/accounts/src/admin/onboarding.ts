import type { AdminApp, AdminRouteCtx } from "./context";

import { emailEnabled } from "../email";
import { sendTestWelcomeEmail } from "../onboarding-flow";
import { parseOnboardingPatch, publicOnboardingSettings } from "../onboarding";

export function registerOnboardingRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body } = ctx;
  // ---- onboarding settings (Admin)
  app.get("/api/admin/onboarding", async (c) => {
    const g = await guard(c, false, "accounts.onboarding.manage");
    if ("error" in g) return g.error;
    const settings = await g.access.getOnboardingSettings();
    return c.json({ settings: publicOnboardingSettings(settings) });
  });

  app.post("/api/admin/onboarding", async (c) => {
    const g = await guard(c, true, "accounts.onboarding.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const patch = parseOnboardingPatch(b);
    const settings = await g.access.updateOnboardingSettings(patch, g.user.id);
    await log(c, g.access, g.user, "onboarding.updated", "onboarding", {
      patch: Object.keys(patch),
    });
    return c.json({ settings: publicOnboardingSettings(settings) });
  });

  app.post("/api/admin/onboarding/test-welcome", async (c) => {
    const g = await guard(c, true, "accounts.onboarding.manage");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env))
      return c.json(
        {
          error: "EMAIL_DISABLED",
          message:
            "Email is not set up here, so nothing was sent. Copy the link and send it yourself.",
        },
        503,
      );
    try {
      await sendTestWelcomeEmail(c.env, g.access, deps.fetch, {
        id: g.user.id,
        email: g.user.email,
        name: g.user.name || null,
      });
    } catch {
      return c.json(
        {
          error: "EMAIL_FAILED",
          message: "The test email didn't send. Check the email settings, then try again.",
        },
        502,
      );
    }
    await log(c, g.access, g.user, "onboarding.test_welcome", g.user.email, { via: "admin" });
    return c.json({ ok: true, to: g.user.email });
  });
}
