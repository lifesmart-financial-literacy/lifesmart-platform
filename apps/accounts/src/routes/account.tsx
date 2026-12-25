import { agreements, copyLinkWorks } from "../account/privacy";
import { isChoice, readChoices, whoseChoices } from "../email-choices";
import { findDeletion } from "../governance/deletion";
import { dataCopyPage, privacyPage } from "../pages/account/privacy";
import { emailChoicesPage } from "../pages/email-choices";
import { ukDate } from "../ui/format";
import { languagesOn, rememberLanguage } from "../i18n/choose";
import { rememberTheme } from "../theme";
import { parseThemePreference } from "../staff";
import { persistProfilePatch } from "../profile";
import { m, t } from "../i18n";
import { getRetention } from "../retention";
import { dataPage } from "../pages/account/data";
import { currentSecret, olderSecrets } from "../secrets";
import type { Child } from "hono/jsx";
import { inviteForToken, normalizeEmail } from "../access";
import { findEmailChange } from "../account/email-change";
import { listEvents } from "../account/events";
import { findRecovery } from "../account/recovery";
import { loadSecurity } from "../account/security";
import { markActivitySeen, markSetupFinished, saveUserSettings } from "../account/settings";
import { loadBrand } from "../orgs/brand";
import { oidcEnabled } from "../auth";
import { listConnectedApps } from "../connected-apps";
import { emailEnabled } from "../email";
import { errorFields, log } from "../observability";
import { homePage } from "../pages/account/home";
import * as other from "../pages/account/other";
import * as security from "../pages/account/security";
import * as auth from "../pages/auth";
import {
  deleteSessionById,
  listUserSessions,
  sessionAdapter,
  sessionLifetimeCopy,
  toPublicSession,
  verifyNotMeToken,
} from "../sessions";
import type { Viewer } from "../viewer";
import { acceptPolicies, outstandingPolicies } from "../governance/policies";
import { readJson, sameSiteRequest } from "../lib/http";
import type { App, Ctx, Shared } from "./context";

const NOTICES: Record<string, string> = {
  verified: m("Thanks, your email is confirmed."),
  "email-changed": m("Your email address has been changed and confirmed."),
  linked: m("Your account is now connected."),
  welcome: m("Welcome to LifeSmart! Your account is ready."),
};
const ACTIVITY_PAGE = 30;
/** A path on this site, never another one. */
const localPath = (value: unknown) =>
  typeof value === "string" && /^\/(?![/\\])[^\s\\]*$/.test(value) ? value : "/";

/** Every page a staff member opens as someone else goes in the audit log. */
export async function noteLook(deps: Shared["deps"], c: Ctx, viewer: Viewer) {
  if (!viewer.viewedBy) return;
  await deps.access(c.env).audit({
    actorId: viewer.viewedBy.id,
    actorEmail: viewer.viewedBy.email,
    action: "view_as.page",
    target: viewer.email,
    detail: { page: c.req.path, userId: viewer.id },
    ip: c.req.header("cf-connecting-ip") ?? null,
  });
}

/** Sends someone with a policy still to agree to there first. Looking as them never does. */
export async function agreeFirst(deps: Shared["deps"], c: Ctx, viewer: Viewer) {
  if (viewer.viewedBy) return null;
  if (!(await outstandingPolicies(c.env, deps.sql(c.env), viewer.id)).length) return null;
  const { pathname, search } = new URL(c.req.url);
  return c.redirect(`/agree?next=${encodeURIComponent(pathname + search)}`);
}

export function registerAccountPages(app: App, shared: Shared) {
  const { deps, site, send, errorPage } = shared;

  /** A page for the signed-in person. Anyone else signs in first and comes back. */
  const page = (
    path: string,
    render: (c: Ctx, viewer: Viewer) => Promise<Child | Response> | Child | Response,
  ) =>
    app.get(path, async (c) => {
      const viewer = await shared.viewer(c);
      if (!viewer) {
        const url = new URL(c.req.url);
        return c.redirect(`/sign-in?redirect=${encodeURIComponent(url.pathname + url.search)}`);
      }
      const agree = await agreeFirst(deps, c, viewer);
      if (agree) return agree;
      await noteLook(deps, c, viewer);
      const out = await render(c, viewer);
      return out instanceof Response ? out : send(c, out as { toString(): string });
    });

  const asUser = (viewer: Viewer) => ({
    id: viewer.id,
    email: viewer.email,
    name: viewer.name,
    role: viewer.role,
  });
  const pendingInvite = async (c: Ctx, viewer: Viewer) => {
    if (!viewer.emailVerified) return null;
    const access = deps.access(c.env);
    const invite = await access.findPendingInviteByEmail(normalizeEmail(viewer.email));
    if (!invite?.organisationId) return null;
    if (invite.principal === "external" && viewer.principal === "employee") return null;
    return { invite, organisation: (await access.orgs.get(invite.organisationId))?.name ?? null };
  };

  app.get("/", async (c) => {
    const error = c.req.query("error");
    if (error) return errorPage(c, error);
    const viewer = await shared.viewer(c);
    if (!viewer) return c.redirect("/sign-in");
    const agree = await agreeFirst(deps, c, viewer);
    if (agree) return agree;
    await noteLook(deps, c, viewer);
    const notice = Object.keys(NOTICES).find((k) => c.req.query(k) !== undefined);
    const access = deps.access(c.env);
    const sql = deps.sql(c.env);
    const settings = await access.getOnboardingSettings();
    const setup = settings.checklist && !viewer.settings.setupFinished;
    // Straight after creating the account, setup comes first. Later it is only a suggestion.
    if (notice === "welcome" && setup) return c.redirect("/setup");
    const [{ apps }, state, events, invite] = await Promise.all([
      shared.launcher(c.env, asUser(viewer)),
      loadSecurity(c.env, sql, viewer),
      listEvents(sql, viewer.id, { limit: 4 }),
      pendingInvite(c, viewer),
    ]);
    return send(
      c,
      homePage({
        site: site(c),
        viewer,
        notice: notice && t(NOTICES[notice]!),
        apps: [...apps].sort((a, b) => Number(a.locked) - Number(b.locked)),
        security: state,
        events,
        invite,
        // These are LifeSmart's own staff documents.
        links: viewer.principal === "employee" ? settings.resourceLinks : [],
        setup,
      }),
    );
  });
  /** A plain form, so it works before sign-in and without JavaScript. */
  const plainForm = (
    path: string,
    save: (c: Ctx, to: unknown, me: () => Promise<Viewer | null>) => Promise<void>,
  ) =>
    app.post(path, async (c) => {
      // Our pages send no referrer, so a plain form says its origin is "null". A browser's own
      // Sec-Fetch-Site says where it came from, and another site cannot change it.
      if (c.req.header("sec-fetch-site") !== "same-origin" && !sameSiteRequest(c)) {
        return errorPage(c, "forbidden_origin", 403);
      }
      const { to, next } = await c.req.parseBody();
      await save(c, to, () => shared.viewer(c, true));
      return c.redirect(localPath(next), 303);
    });
  plainForm("/theme", async (c, to, me) => {
    const theme = parseThemePreference(to);
    if (!theme) return;
    rememberTheme(c, theme);
    const viewer = await me();
    if (!viewer) return;
    await persistProfilePatch(viewer.auth, deps.access(c.env), viewer.id, {
      themePreference: theme,
    });
  });
  plainForm("/language", async (c, to, me) => {
    const language = languagesOn(c.env).find((code) => code === to);
    if (language) {
      rememberLanguage(c, language);
      const viewer = await me();
      if (viewer) await saveUserSettings(deps.sql(c.env), viewer.id, { language });
    }
  });

  app.get("/agree", async (c) => {
    const viewer = await shared.viewer(c);
    if (!viewer) return c.redirect("/sign-in?redirect=%2Fagree");
    const policies = await outstandingPolicies(c.env, deps.sql(c.env), viewer.id);
    const next = localPath(c.req.query("next"));
    if (!policies.length) return c.redirect(next);
    return send(c, other.agreePage({ site: site(c), viewer, policies, next }));
  });
  app.post("/api/me/agree", async (c) => {
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const viewer = await shared.viewer(c, true);
    if (!viewer) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const { next } = await readJson<{ next: string }>(c);
    await acceptPolicies(deps.sql(c.env), viewer, ["privacy", "terms"], "account");
    return c.json({ ok: true, next: localPath(next) });
  });
  app.get("/apps", (c) => c.redirect("/", 302));

  page("/setup", async (c, viewer) =>
    other.setupPage({
      site: site(c),
      viewer,
      step: other.setupStep(c.req.query("step")),
      apps: (await shared.launcher(c.env, asUser(viewer))).apps,
      security: await loadSecurity(c.env, deps.sql(c.env), viewer),
    }),
  );
  page("/setup/done", async (c, viewer) => {
    if (!viewer.viewedBy) await markSetupFinished(deps.sql(c.env), viewer.id);
    return c.redirect("/");
  });

  page("/security", async (c, viewer) => {
    // Google sends people back here when connecting an account goes wrong.
    const error = c.req.query("error");
    if (error) return errorPage(c, error);
    if (c.req.query("mfa") === "required") return c.redirect("/security/two-step");
    const sql = deps.sql(c.env);
    return security.overviewPage({
      site: site(c),
      viewer,
      security: await loadSecurity(c.env, sql, viewer),
      events: await listEvents(sql, viewer.id, { limit: 5 }),
      devices: viewer.sessions.length,
    });
  });
  page("/security/sign-in", async (c, viewer) =>
    security.signInMethodsPage({
      site: site(c),
      viewer,
      security: await loadSecurity(c.env, deps.sql(c.env), viewer),
    }),
  );
  page("/security/two-step", async (c, viewer) =>
    security.twoStepPage({
      site: site(c),
      viewer,
      security: await loadSecurity(c.env, deps.sql(c.env), viewer),
    }),
  );
  page("/security/devices", (c, viewer) =>
    security.devicesPage({
      site: site(c),
      viewer,
      sessions: viewer.sessions
        .map((row) => toPublicSession(row, { currentId: viewer.session.id }))
        .sort(
          (a, b) =>
            Number(b.current) - Number(a.current) || (a.lastActiveAt < b.lastActiveAt ? 1 : -1),
        ),
      policy: sessionLifetimeCopy(viewer.adminPolicy),
    }),
  );
  page("/security/apps", async (c, viewer) =>
    security.connectedAppsPage({
      site: site(c),
      viewer,
      apps: oidcEnabled(c.env) ? await listConnectedApps(viewer.auth, viewer.id) : [],
    }),
  );
  page("/security/activity", async (c, viewer) => {
    const sql = deps.sql(c.env);
    const raw = c.req.query("before") ?? "";
    const before = raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw).toISOString() : null;
    const events = await listEvents(sql, viewer.id, { limit: ACTIVITY_PAGE + 1, before });
    const shown = events.slice(0, ACTIVITY_PAGE);
    if (!before && viewer.unseen && !viewer.viewedBy) await markActivitySeen(sql, viewer.id);
    return security.activityPage({
      site: site(c),
      viewer: { ...viewer, unseen: 0 },
      events: shown,
      first: !before,
      next:
        events.length > ACTIVITY_PAGE
          ? `/security/activity?before=${encodeURIComponent(shown.at(-1)!.at)}`
          : null,
    });
  });

  // Links in emails open these without a session. Each asks before it does anything.
  const token = (c: Ctx) => {
    c.header("referrer-policy", "no-referrer");
    return c.req.query("token") ?? "";
  };
  app.get("/security/email", async (c) => {
    const link = token(c);
    const change = await findEmailChange(deps.sql(c.env), link, "confirm");
    if (!change) return errorPage(c, "invalid_token", 410);
    return send(
      c,
      auth.linkPage(shared.authContext(c, ""), {
        title: t("Confirm your new email"),
        text: t`Use ${String(change.new_email)} to sign in to LifeSmart from now on.`,
        path: "/api/email-change/confirm",
        token: link,
        button: t("Confirm email"),
        done: {
          title: t("Email changed"),
          text: t`Sign in with ${String(change.new_email)} next time.`,
          href: "/?email-changed=1",
          label: t("Continue"),
        },
      }),
    );
  });
  app.get("/security/email/stop", async (c) => {
    const link = token(c);
    const change = await findEmailChange(deps.sql(c.env), link, "cancel");
    if (!change) return errorPage(c, "invalid_token", 410);
    const undo = change.status === "done";
    return send(
      c,
      auth.linkPage(shared.authContext(c, ""), {
        title: undo ? t("Put your old email back?") : t("Stop this email change?"),
        text: undo
          ? t`Your account goes back to ${String(change.old_email)}. Every device is signed out, and we email you a link to set a new password.`
          : t`Your account keeps ${String(change.old_email)}. Every device is signed out, and we email you a link to set a new password.`,
        path: "/api/email-change/stop",
        token: link,
        button: undo ? t("Put it back") : t("Stop the change"),
        done: {
          title: t("Your account is safe"),
          text: t("Every device is signed out. Check your inbox for a link to set a new password."),
          href: "/sign-in",
          label: t("Sign in"),
        },
      }),
    );
  });
  app.get("/privacy/keep", async (c) => {
    const link = token(c);
    const waiting = await findDeletion(deps.sql(c.env), link);
    if (!waiting) return errorPage(c, "invalid_token", 410);
    return send(
      c,
      auth.linkPage(shared.authContext(c, ""), {
        title: t("Keep your account?"),
        text: t`It will be deleted on ${ukDate(waiting.deleteAfter)} unless you keep it. If you did not ask for this, change your password too.`,
        path: "/api/account/keep",
        token: link,
        button: t("Keep my account"),
        done: {
          title: t("Your account is staying"),
          text: t("Nothing was deleted. Sign in to carry on."),
          href: "/sign-in",
          label: t("Sign in"),
        },
      }),
    );
  });
  app.get("/emails", async (c) => {
    const link = token(c);
    const who = await whoseChoices(c.env, link);
    const choices = who && (await readChoices(deps.sql(c.env), who));
    if (!choices) return errorPage(c, "invalid_token", 410);
    const stop = c.req.query("stop");
    return send(
      c,
      emailChoicesPage(shared.authContext(c, ""), {
        token: link,
        stop: isChoice(stop) ? stop : null,
        choices,
      }),
    );
  });
  app.get("/recover", (c) => {
    if (!emailEnabled(c.env)) return c.redirect("/sign-in");
    return send(c, auth.recoverPage(shared.authContext(c, "")));
  });
  app.get("/recover/start", async (c) => {
    const link = token(c);
    const request = await findRecovery(deps.sql(c.env), link);
    if (!request) return errorPage(c, "invalid_token", 410);
    const readyAt = request.ready_at ? new Date(request.ready_at as string) : null;
    return send(c, auth.recoverStartPage(shared.authContext(c, ""), { token: link, readyAt }));
  });
  app.get("/recover/stop", async (c) => {
    const link = token(c);
    const request = await findRecovery(deps.sql(c.env), link, "cancel");
    if (!request) return errorPage(c, "invalid_token", 410);
    return send(
      c,
      auth.linkPage(shared.authContext(c, ""), {
        title: t("Stop this recovery?"),
        text: t(
          "Nothing on your account changes. If you did not start it, change your password too.",
        ),
        path: "/api/recovery/stop",
        token: link,
        button: t("Stop recovery"),
        done: {
          title: t("Recovery stopped"),
          text: t("Your sign-in methods are as they were."),
          href: "/security/activity",
          label: t("Check your account"),
        },
      }),
    );
  });
  app.get("/security/not-me", async (c) => {
    // The email may be older than the newest secret.
    const tried = await Promise.all(
      [currentSecret(c.env), ...olderSecrets(c.env)].map((s) => verifyNotMeToken(s, token(c))),
    );
    const parsed = tried.find(Boolean);
    if (!parsed) return errorPage(c, "invalid_token");
    const instance = deps.auth(c.env);
    const adapter = await sessionAdapter(instance);
    const rows = await listUserSessions(adapter, parsed.userId);
    if (rows.some((s) => s.id === parsed.sessionId)) {
      await deleteSessionById(adapter, parsed.sessionId);
    }
    const ctx = await instance.$context;
    const user = await ctx.internalAdapter.findUserById(parsed.userId);
    if (user?.email && emailEnabled(c.env)) {
      try {
        await instance.api.requestPasswordReset({
          body: {
            email: user.email,
            redirectTo: new URL("/reset-password", c.env.ACCOUNTS_URL).toString(),
          },
        });
      } catch (error) {
        log("error", "not-me_password_reset_failed", { ...errorFields(error) });
      }
    }
    return errorPage(c, "not_me");
  });

  // An invitation for someone who already has an account: sign in, then accept.
  app.get("/invite/accept", async (c) => {
    const link = token(c);
    const access = deps.access(c.env);
    const invite = await inviteForToken(access, link);
    if (!invite) return errorPage(c, "invite_invalid", 410, { token: link });
    const viewer = await shared.viewer(c, true);
    const org = invite.organisationId
      ? await loadBrand(deps.sql(c.env), invite.organisationId)
      : null;
    return send(
      c,
      auth.joinPage(auth.branded(shared.authContext(c, ""), org), {
        token: link,
        email: invite.email,
        organisation: org?.name ?? "LifeSmart",
        signedInAs: viewer?.email ?? null,
      }),
    );
  });

  page("/profile", async (c, viewer) => {
    const error = c.req.query("error");
    if (error) return errorPage(c, error);
    const targetId = (c.req.query("user") ?? "").trim();
    if (!targetId || targetId === viewer.id) return other.profilePage({ site: site(c), viewer });
    if (!viewer.can("accounts.users.staff")) return errorPage(c, "not_found", 404);
    const ctx = await viewer.auth.$context;
    const person = await ctx.internalAdapter.findUserById(targetId);
    if (!person) return errorPage(c, "not_found", 404);
    const access = deps.access(c.env);
    const effective = await access.effectivePermissions(person.id, {
      email: person.email,
    });
    return other.staffProfilePage({
      site: site(c),
      viewer,
      person: {
        id: person.id,
        name: person.name,
        email: person.email,
        image: person.image ?? null,
      },
      profile: await access.getStaffProfile(person.id),
      employee: effective.principal === "employee",
      organisation: effective.organisationName,
    });
  });
  page("/privacy", async (c, viewer) => {
    const [apps, agreed] = await Promise.all([
      listConnectedApps(viewer.auth, viewer.id),
      agreements(deps.sql(c.env), viewer.id),
    ]);
    return privacyPage({
      site: site(c),
      viewer,
      apps: apps.map((app) => app.name),
      agreements: agreed,
      email: emailEnabled(c.env),
    });
  });
  page("/privacy/copy", async (c, viewer) => {
    const link = token(c);
    return (await copyLinkWorks(deps.sql(c.env), viewer.id, link))
      ? dataCopyPage({ site: site(c), viewer, token: link })
      : errorPage(c, "invalid_token", 410);
  });
  page("/privacy/data", async (c, viewer) => {
    const [kept, logs] = await Promise.all([
      getRetention(deps.sql(c.env)),
      deps.access(c.env).getLogSettings(),
    ]);
    const periods = {
      ...kept,
      emailDays: logs.emailRetentionDays,
      auditDays: logs.auditRetentionDays,
    };
    return dataPage({ site: site(c), viewer, periods });
  });
  page("/access", async (c, viewer) =>
    other.accessPage({
      site: site(c),
      viewer,
      apps: (await shared.launcher(c.env, asUser(viewer))).apps,
    }),
  );
  page("/help", (c, viewer) =>
    other.helpPage({
      site: site(c),
      viewer,
      topic: c.req.query("topic")?.slice(0, 40),
      errorCode: c.req.query("code")?.slice(0, 80),
      reference: c.req.query("reference")?.slice(0, 80),
      from: c.req.query("from")?.slice(0, 200),
    }),
  );

  // Backwards-compatible deep links for emails and bookmarks.
  for (const [from, to] of [
    ["/account", "/"],
    ["/security/2fa", "/security/two-step"],
    ["/security/password", "/security/sign-in#password"],
    ["/privacy/delete", "/privacy#delete"],
    ["/permissions", "/access"],
  ] as const) {
    app.get(from, (c) => c.redirect(to, 302));
  }
}
