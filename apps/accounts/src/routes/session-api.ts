// Who is signed in, for the apps: the session, its features, and the Firebase bridge.
import type { Answer } from "../contracts";
import type { App, Shared } from "./context";
import { authContextClaims } from "../mfa";
import {
  createCustomToken,
  createFirebaseUser,
  lookupUidByEmail,
  serviceAccounts,
  setCustomUserClaims,
} from "../firebase/serviceAccount";
import { errorFields, log } from "../observability";
import { flagsFor } from "../platform";
import { identityClaims } from "../rbac";
import { listUserSessions, openSessions, sessionAdapter, stillOpen } from "../sessions";
import { readJson, sameSiteRequest } from "../lib/http";

export function registerSessionApi(app: App, { deps, selfAccess }: Shared) {
  /** Which features are on for the signed-in person. Apps read this through the auth client. */
  app.get("/api/me/flags", async (c) => {
    c.header("cache-control", "no-store");
    const session = await deps.auth(c.env).api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const effective = await deps.access(c.env).effectivePermissions(session.user.id, {
      email: session.user.email,
    });
    return c.json({
      flags: await flagsFor(deps.sql(c.env), {
        id: session.user.id,
        orgs: effective.memberships.map((m) => m.id),
        level: effective.accessLevel,
      }),
    });
  });

  app.get("/api/session", async (c) => {
    c.header("cache-control", "no-store");
    // Always the database, never the cookie cache: apps rely on this to learn a session was
    // ended (for example after the person enrols a second step).
    const session = await deps.auth(c.env).api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    if (!session) {
      return c.json({ authenticated: false, user: null, expiresAt: null }, 401);
    }
    const u = session.user;
    const adapter = await sessionAdapter(deps.auth(c.env));
    const [{ effective, mfa }, rows, amr] = await Promise.all([
      selfAccess(c.env, {
        id: u.id,
        email: u.email,
        role: (u as { role?: string | null }).role,
      }),
      listUserSessions(adapter, u.id),
      deps.mfa(c.env).sessionAuth(session.session.id),
    ]);
    const current = { id: session.session.id, headers: c.req.raw.headers };
    const { live } = await openSessions(adapter, u, effective, current, rows);
    if (!stillOpen(live, session.session.id, c.req.raw.headers)) {
      return c.json({ authenticated: false, user: null, expiresAt: null }, 401);
    }
    return c.json<Answer<"session">>({
      authenticated: true,
      user: {
        id: u.id,
        email: u.email,
        name: u.name,
        image: u.image ?? null,
        emailVerified: u.emailVerified,
      },
      expiresAt: new Date(session.session.expiresAt).toISOString(),
      permissions: effective.permissionsClaim ?? effective.permissions,
      roles: effective.roles,
      ...identityClaims(effective),
      mfa,
      auth: authContextClaims(amr),
    });
  });

  // Firebase custom token for apps that still read Firestore (Home, Financial Quiz).
  app.post("/api/firebase-token", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const body = await readJson<{ projectId?: unknown }>(c);
    const projectId = typeof body.projectId === "string" ? body.projectId : "";
    const sa = serviceAccounts(c.env).get(projectId);
    if (!sa) return c.json({ error: "UNKNOWN_PROJECT" }, 404);

    // Fresh from the database (not the 5-minute cookie cache), so a disabled account stops here.
    const session = await deps
      .auth(c.env)
      .api.getSession({ headers: c.req.raw.headers, query: { disableCookieCache: true } });
    if (!session) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const { user } = session;

    const links = deps.links(c.env);
    let uid = await links.get(user.id, projectId);
    if (!uid && user.emailVerified) {
      // Verified email (e.g. Google): adopt the existing Firebase account for that email.
      const existing = await lookupUidByEmail(sa, user.email, deps.fetch);
      if (existing) {
        uid = await links.put(user.id, projectId, existing);
      } else {
        // No Firebase user for this email yet: create one that carries the verified email
        // (Firestore rules may read request.auth.token.email). Best effort: on failure the
        // custom token still works, it just signs in an email-less user as before.
        try {
          await createFirebaseUser(
            sa,
            { localId: user.id, email: user.email, displayName: user.name },
            deps.fetch,
          );
        } catch (error) {
          log("error", "firebase_user_create_failed", { projectId, ...errorFields(error) });
        }
      }
    }
    if (!uid) uid = await links.put(user.id, projectId, user.id);

    const { effective } = await selfAccess(c.env, {
      id: user.id,
      email: user.email,
      role: (user as { role?: string | null }).role,
    });
    const claims = {
      lifesmart_user_id: user.id,
      permissions: effective.permissionsClaim ?? effective.permissions,
      ...identityClaims(effective),
    };
    try {
      await setCustomUserClaims(sa, uid, claims, deps.fetch);
    } catch (error) {
      log("error", "firebase_custom_claims_update_failed", { projectId, ...errorFields(error) });
    }
    const token = await createCustomToken(sa, uid, claims);
    return c.json({ token, uid, expiresIn: 3600 });
  });
}
