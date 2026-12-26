// A person's own sessions, connected apps, profile, onboarding and current organisation.
import { rememberTheme } from "../theme";
import type { App, Ctx, Shared } from "./context";
import { isOrgRuleError } from "../orgs";
import { isTotpUri, totpQrSvg } from "../qr";
import { listConnectedApps } from "../connected-apps";
import {
  loadPublicProfile,
  markOnboardingProfileDone,
  parseProfilePatch,
  persistProfilePatch,
  resolveProfileUser,
  storeAvatarInR2,
  withoutWorkFields,
} from "../profile";
import { oidcEnabled } from "../auth";
import {
  openSessions,
  stillOpen,
  sessionAdapter,
  sessionLifetimeCopy,
  sessionPolicy,
  toPublicSession,
} from "../sessions";
import { readJson, sameSiteRequest } from "../lib/http";
import { rememberActiveOrg } from "../active-org";
import { sessionUser } from "../admin";

export function registerMeApi(app: App, { deps, selfAccess }: Shared) {
  // QR code for the authenticator-app setup link (rendered here so no script is loaded
  // from elsewhere). Needs a session; nothing is stored or logged.
  app.post("/api/security/totp-qr", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const body = await readJson<{ uri?: unknown }>(c);
    if (!isTotpUri(body.uri)) return c.json({ error: "INVALID_URI" }, 400);
    return c.json({ svg: totpQrSvg(body.uri) });
  });

  async function requireLiveSession(c: Ctx) {
    const auth = deps.auth(c.env);
    const session = await auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    if (!session) return { error: c.json({ error: "UNAUTHENTICATED" }, 401) } as const;
    const u = session.user as typeof session.user & { role?: string | null };
    const { effective } = await selfAccess(c.env, u);
    const adapter = await sessionAdapter(auth);
    const { live, adminPolicy } = await openSessions(adapter, u, effective, {
      id: session.session.id,
      headers: c.req.raw.headers,
    });
    const policy = sessionPolicy(adminPolicy);
    if (!stillOpen(live, session.session.id, c.req.raw.headers)) {
      return { error: c.json({ error: "UNAUTHENTICATED" }, 401) } as const;
    }
    return { auth, session, user: u, adapter, live, policy, adminPolicy };
  }

  app.get("/api/me/sessions", async (c) => {
    c.header("cache-control", "no-store");
    const g = await requireLiveSession(c);
    if ("error" in g) return g.error;
    const sessions = g.live
      .map((row) => toPublicSession(row, { currentId: g.session.session.id }))
      .sort((a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime());
    return c.json({
      sessions,
      currentId: g.session.session.id,
      policy: {
        admin: g.adminPolicy,
        expiresLabel: g.policy.expiresLabel,
        idleLabel: g.policy.idleLabel,
        copy: sessionLifetimeCopy(g.adminPolicy),
      },
    });
  });

  app.get("/api/me/connected-apps", async (c) => {
    c.header("cache-control", "no-store");
    const g = await requireLiveSession(c);
    if ("error" in g) return g.error;
    if (!oidcEnabled(c.env)) return c.json({ apps: [] });
    const apps = await listConnectedApps(g.auth, g.user.id);
    return c.json({ apps });
  });

  function profilePatchAllowed(c: Ctx): boolean {
    const authz = c.req.header("authorization") ?? "";
    if (/^Bearer\s+\S+/i.test(authz)) return true;
    return sameSiteRequest(c);
  }

  app.get("/api/profile/me", async (c) => {
    c.header("cache-control", "no-store");
    const auth = deps.auth(c.env);
    const user = await resolveProfileUser(auth, c.env, c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const session = await auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    const profile = await loadPublicProfile(deps.access(c.env), {
      ...user,
      emailVerified: session?.user
        ? (session.user as { emailVerified?: boolean }).emailVerified
        : undefined,
    });
    return c.json({ profile });
  });

  app.patch("/api/profile/me", async (c) => {
    c.header("cache-control", "no-store");
    if (!profilePatchAllowed(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const auth = deps.auth(c.env);
    const user = await resolveProfileUser(auth, c.env, c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const body = await readJson<Record<string, unknown>>(c);
    const parsed = parseProfilePatch(body as Record<string, unknown>);
    if ("error" in parsed) {
      return c.json({ error: parsed.error, ...(parsed.field ? { field: parsed.field } : {}) }, 400);
    }
    const access = deps.access(c.env);
    const external = (await access.orgs.getPrincipal(user.id)) === "external";
    const patch = external ? withoutWorkFields(parsed) : parsed;
    const result = await persistProfilePatch(auth, access, user.id, patch);
    if (!result.ok) {
      const status = (result.status === 404 ? 404 : 400) as 400 | 404;
      return c.json({ error: result.error }, status);
    }
    // So the sign-in page looks the same after they sign out.
    if (patch.themePreference) rememberTheme(c, patch.themePreference);
    await markOnboardingProfileDone(access, user.id, {
      name: result.user.name,
      image: result.user.image,
    });
    const profile = await loadPublicProfile(access, result.user);
    return c.json({ profile });
  });

  app.post("/api/profile/avatar", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const auth = deps.auth(c.env);
    const user = await sessionUser(auth, c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const contentType = c.req.header("content-type") || "";
    if (!contentType.startsWith("image/")) return c.json({ error: "INVALID_IMAGE" }, 400);
    const bytes = await c.req.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > 500 * 1024) {
      return c.json({ error: "INVALID_IMAGE" }, 400);
    }
    const url = await storeAvatarInR2(c.env, user.id, bytes, contentType);
    if (!url) return c.json({ error: "AVATAR_STORAGE_DISABLED" }, 503);
    const access = deps.access(c.env);
    const result = await persistProfilePatch(auth, access, user.id, { image: url });
    if (!result.ok) {
      const status = (result.status === 404 ? 404 : 400) as 400 | 404;
      return c.json({ error: result.error }, status);
    }
    await markOnboardingProfileDone(access, user.id, { name: result.user.name, image: url });
    const profile = await loadPublicProfile(access, result.user);
    return c.json({ url, profile });
  });

  // First-login onboarding checklist + permission-driven apps directory.
  app.get("/api/me/onboarding", async (c) => {
    c.header("cache-control", "no-store");
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const access = deps.access(c.env);
    let settings;
    try {
      settings = await access.getOnboardingSettings();
    } catch {
      return c.json({
        checklist: false,
        appsDirectory: false,
        progress: null,
        apps: [],
        resourceLinks: [],
      });
    }
    const { effective } = await selfAccess(c.env, user);
    const { appsForIdentity } = await import("../onboarding");
    const progress = settings.checklist ? await access.getOnboardingProgress(user.id) : null;
    return c.json({
      checklist: settings.checklist,
      appsDirectory: settings.appsDirectory,
      resourceLinks: settings.resourceLinks,
      progress: progress
        ? {
            profileDone: progress.profileDone,
            securityDone: progress.securityDone,
            appsDone: progress.appsDone,
            dismissed: Boolean(progress.dismissedAt),
          }
        : null,
      apps: settings.appsDirectory
        ? appsForIdentity(effective.permissions, effective.principal, effective.entitlements).map(
            (a) => ({
              id: a.id,
              name: a.name,
              url: a.url,
              blurb: a.blurb,
            }),
          )
        : [],
      accessLevel: effective.roles.map((r) => r.name),
    });
  });

  app.post("/api/me/onboarding", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const body = await readJson<{
      profileDone?: unknown;
      securityDone?: unknown;
      appsDone?: unknown;
      dismiss?: unknown;
    }>(c);
    const access = deps.access(c.env);
    const patch: {
      profileDone?: boolean;
      securityDone?: boolean;
      appsDone?: boolean;
      dismissedAt?: Date | null;
    } = {};
    if (typeof body.profileDone === "boolean") patch.profileDone = body.profileDone;
    if (typeof body.securityDone === "boolean") patch.securityDone = body.securityDone;
    if (typeof body.appsDone === "boolean") patch.appsDone = body.appsDone;
    if (body.dismiss === true) patch.dismissedAt = new Date();
    const progress = await access.setOnboardingProgress(user.id, patch);
    return c.json({
      progress: {
        profileDone: progress.profileDone,
        securityDone: progress.securityDone,
        appsDone: progress.appsDone,
        dismissed: Boolean(progress.dismissedAt),
      },
    });
  });

  app.post("/api/me/active-org", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const session = await deps.auth(c.env).api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    if (!session) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const body = await readJson<{ organisationId?: unknown }>(c);
    const organisationId =
      typeof body.organisationId === "string" ? body.organisationId.trim() : "";
    if (!organisationId)
      return c.json({ error: "INVALID_ORG", message: "Choose an organisation." }, 400);
    try {
      await deps.access(c.env).orgs.setActive(session.user.id, organisationId, session.session.id);
    } catch (error) {
      if (isOrgRuleError(error)) {
        return c.json({ error: error.code, message: error.message }, 400);
      }
      throw error;
    }
    rememberActiveOrg(c, organisationId);
    return c.json({ ok: true });
  });
}
