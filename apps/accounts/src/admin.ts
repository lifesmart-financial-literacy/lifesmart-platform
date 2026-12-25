import type { Hono } from "hono";
import { createAdminContext, type AdminDeps, type AppEnv } from "./admin/context";
import { registerInviteRoutes } from "./admin/invites";
import { registerUserRoutes } from "./admin/users";
import { registerDomainRoutes } from "./admin/domains";
import { registerEmailRoutes } from "./admin/emails";
import { registerMeRoutes } from "./admin/me";
import { registerOnboardingRoutes } from "./admin/onboarding";
import { registerRoleRoutes } from "./admin/roles";
import { registerKeyRoutes } from "./admin/keys";
import { registerOrgRoutes } from "./admin/orgs";
import { registerSystemRoutes } from "./admin/system";
import { registerPeopleRoutes } from "./admin/people";
import { registerRecordRoutes } from "./admin/records";
import { registerClientRoutes } from "./admin/clients";
import { registerBillingAdmin } from "./billing/routes";
import { registerWebhookRoutes } from "./admin/webhooks";
import { registerInsightRoutes } from "./admin/insights";
import { registerGovernanceRoutes } from "./admin/governance";
import { registerPlatformRoutes } from "./admin/platform";
import { registerViewAsRoutes } from "./admin/view-as";

export { ADMIN_RATE_LIMIT, sessionUser, type AdminDeps } from "./admin/context";

export function registerAdminRoutes(app: Hono<AppEnv>, deps: AdminDeps) {
  const ctx = createAdminContext(deps);
  registerInviteRoutes(app, ctx);
  registerUserRoutes(app, ctx);
  registerDomainRoutes(app, ctx);
  registerEmailRoutes(app, ctx);
  registerMeRoutes(app, ctx);
  registerOnboardingRoutes(app, ctx);
  registerRoleRoutes(app, ctx);
  registerKeyRoutes(app, ctx);
  registerOrgRoutes(app, ctx);
  registerBillingAdmin(app, ctx);
  registerSystemRoutes(app, ctx);
  registerPeopleRoutes(app, ctx);
  registerRecordRoutes(app, ctx);
  registerViewAsRoutes(app, ctx);
  registerPlatformRoutes(app, ctx);
  registerGovernanceRoutes(app, ctx);
  registerClientRoutes(app, ctx);
  registerWebhookRoutes(app, ctx);
  registerInsightRoutes(app, ctx);
}
