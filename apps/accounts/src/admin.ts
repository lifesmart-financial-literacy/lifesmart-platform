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

export { ADMIN_RATE_LIMIT, isAdmin, sessionUser, type AdminDeps } from "./admin/context";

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
  registerSystemRoutes(app, ctx);
}
