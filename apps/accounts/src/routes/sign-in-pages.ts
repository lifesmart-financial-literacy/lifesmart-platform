// Every page a signed-out person can see. `redirect` is checked against the same origin policy as CORS.
import { GRACE_DAYS } from "../governance/deletion";
import { emailDomain } from "../access";
import { waysForDomain } from "../orgs/ways";
import { t } from "../i18n";
import type { App, Ctx, Shared } from "./context";
import type { Env } from "../env";
import * as authPages from "../pages/auth";
import { branded } from "../pages/auth";
import { beginSignIn } from "../orgs/portal-directory";
import { connectionForEmail, connectionOf } from "../orgs/connections";
import { consentAppFor } from "../apps";
import { emailEnabled } from "../email";
import { inviteForToken, isEmail, normalizeEmail } from "../access";
import { RATE_LIMITS, clientIp, hitRateLimit } from "../rate-limit";
import { isOrgRuleError } from "../orgs";
import { signInPage } from "../pages/sign-in";
import { joinByLinkPage } from "../pages/join-link";
import { loadBrand } from "../orgs/brand";
import { oidcEnabled } from "../auth";
import { openLink, useLink } from "../invites/links";
import { readJson, sameSiteRequest } from "../lib/http";
import { readSecurity } from "../orgs/security";
import { safeRedirect } from "../origins";
import { sessionUser } from "../admin";
import { tooMany } from "./respond";

export function registerSignInPages(app: App, { deps, send, errorPage, authContext }: Shared) {
  // Pages. `redirect` is validated against the same origin policy as CORS.
  const home = (env: Env) => new URL("/", env.ACCOUNTS_URL).toString();
  const returnTo = (c: Ctx, param = "redirect") =>
    safeRedirect(c.env, c.req.query(param), home(c.env));

  app.get("/sign-in", (c) => {
    const notice = c.req.query("deleting")
      ? t`Your account will be deleted in ${GRACE_DAYS} days. To keep it, sign in or use the link we emailed you.`
      : c.req.query("reset")
        ? t("Your password has been changed. Sign in with the new one.")
        : undefined;
    return send(c, signInPage(authContext(c, returnTo(c)), { notice }));
  });
  // For people whose school or company has its own sign-in.
  app.get("/sign-in/organisation", (c) =>
    send(c, authPages.organisationSignInPage(authContext(c, returnTo(c)))),
  );
  app.post("/api/sso/start", async (c) => {
    c.header("cache-control", "no-store");
    if (c.req.header("origin") !== new URL(c.env.ACCOUNTS_URL).origin) {
      return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    }
    const body = await readJson<{ email: string; organisation: string; redirect: string }>(c);
    const sql = deps.sql(c.env);
    const email = String(body.email ?? "");
    const found = body.organisation
      ? await connectionOf(sql, String(body.organisation))
      : await connectionForEmail(sql, email);
    if (!found?.enabled) {
      const message = t(
        "We do not know an organisation sign-in for that address. Use another way.",
      );
      return c.json({ error: "NOT_FOUND", field: "email", message }, 404);
    }
    const url = await beginSignIn(c, deps.auth(c.env), c.env, {
      connection: found.id,
      back: safeRedirect(c.env, String(body.redirect ?? ""), home(c.env)),
      email: isEmail(normalizeEmail(email)) ? email : undefined,
    });
    return c.json({ url });
  });
  // Which ways suit this address, going by its domain alone, so it never says who has an account.
  app.post("/api/sign-in/ways", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const { email } = await readJson<{ email: string }>(c);
    const address = normalizeEmail(String(email ?? ""));
    return c.json(
      await waysForDomain(deps.sql(c.env), isEmail(address) ? emailDomain(address) : ""),
    );
  });
  app.get("/sign-up", (c) => send(c, authPages.signUpPage(authContext(c, returnTo(c)))));
  // Signs out of this browser, then goes back to the app that asked or says that it is done.
  app.get("/sign-out", (c) => {
    const redirect = returnTo(c);
    return send(c, authPages.signOutPage(authContext(c, redirect), redirect !== home(c.env)));
  });
  // Password reset (only when email is configured).
  app.get("/forgot-password", (c) => {
    if (!emailEnabled(c.env)) return c.redirect("/sign-in");
    return send(c, authPages.forgotPage(authContext(c, returnTo(c))));
  });
  app.get("/reset-password", (c) => {
    if (!emailEnabled(c.env)) return c.redirect("/sign-in");
    c.header("referrer-policy", "no-referrer");
    const token = c.req.query("error") ? "" : (c.req.query("token") ?? "");
    return send(c, authPages.resetPage(authContext(c, returnTo(c)), token));
  });
  // An organisation's own way in, with its name and colours. Unknown ones get the usual page.
  app.get("/o/:slug", async (c) => {
    const [row] = await deps.sql(c.env).query(
      `SELECT id, security FROM organisation
       WHERE slug = $1 AND status = 'active' AND kind <> 'internal'`,
      [c.req.param("slug")],
    );
    const org = row ? await loadBrand(deps.sql(c.env), String(row.id)) : null;
    if (!org) return c.redirect("/sign-in");
    if (await sessionUser(deps.auth(c.env), c.req.raw.headers))
      return c.redirect(returnTo(c) || "/");
    const { google, microsoft, code, password, sso } = readSecurity(row!.security);
    const ctx = branded(authContext(c, returnTo(c)), org);
    const own = (await connectionOf(deps.sql(c.env), String(row!.id)))?.enabled;
    return send(
      c,
      signInPage(
        {
          ...ctx,
          google: ctx.google && google,
          microsoft: ctx.microsoft && microsoft,
          code: ctx.code && code,
          password,
        },
        { own: own ? { id: String(row!.id), only: sso } : undefined },
      ),
    );
  });
  // Invitation link: name and email prefilled; the token goes with the sign-up request.
  app.get("/invite", async (c) => {
    c.header("referrer-policy", "no-referrer");
    const token = c.req.query("token") ?? "";
    const invite = await inviteForToken(deps.access(c.env), token);
    if (!invite) return errorPage(c, "invite_invalid", 410, { token });
    const ctx = await deps.auth(c.env).$context;
    if (await ctx.internalAdapter.findUserByEmail(invite.email)) {
      return c.redirect(`/invite/accept?token=${encodeURIComponent(token)}`);
    }
    const org = invite.organisationId
      ? await loadBrand(deps.sql(c.env), invite.organisationId)
      : null;
    return send(
      c,
      authPages.invitePage(branded(authContext(c, ""), org), {
        token,
        email: invite.email,
        name: invite.name,
        organisation: org?.name,
      }),
    );
  });
  // A link several people share. It sends each of them an invitation like any other.
  app.get("/invite/link", async (c) => {
    c.header("referrer-policy", "no-referrer");
    const token = c.req.query("token") ?? "";
    const sql = deps.sql(c.env);
    const link = await openLink(sql, token);
    if (!link) return errorPage(c, "link_invalid", 410);
    const org = await loadBrand(sql, link.organisationId);
    const page = { token, organisation: link.organisation };
    return send(c, joinByLinkPage(branded(authContext(c, ""), org), page));
  });
  app.post("/api/invite-link", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const body = await readJson<{ token: string; email: string; name: string }>(c);
    const email = normalizeEmail(String(body.email ?? ""));
    if (!isEmail(email)) {
      const message = t("Enter a valid email address.");
      return c.json({ error: "INVALID_EMAIL", field: "email", message }, 400);
    }
    const sql = deps.sql(c.env);
    const ip = clientIp(c.req.raw.headers);
    for (const [limit, key] of [
      [RATE_LIMITS.inviteLinkIp, ip],
      [RATE_LIMITS.inviteLinkEmail, email],
    ] as const) {
      const hit = await hitRateLimit(sql, limit, key);
      if (!hit.ok) return tooMany(c, hit.retryAfterSec);
    }
    if (!emailEnabled(c.env)) {
      const message = t("We cannot send email right now. Try again later.");
      return c.json({ error: "EMAIL_DISABLED", message }, 503);
    }
    const name =
      String(body.name ?? "")
        .trim()
        .slice(0, 100) || null;
    const { env } = c;
    const tools = { env, sql, access: deps.access(env), auth: deps.auth(env), fetch: deps.fetch };
    try {
      const out = await useLink(tools, String(body.token ?? ""), { email, name }, ip);
      if ("error" in out) return c.json({ error: out.error, message: out.message }, out.status);
      return c.json(out);
    } catch (error) {
      if (!isOrgRuleError(error)) throw error;
      const message = t(
        "This organisation cannot take anyone else yet. Tell the person who shared the link.",
      );
      return c.json({ error: error.code, message }, 409);
    }
  });
  // "Check your email" after sign-up, with resend.
  app.get("/check-email", (c) =>
    send(
      c,
      authPages.checkEmailPage(
        authContext(c, returnTo(c, "continue")),
        (c.req.query("email") ?? "").slice(0, 254),
      ),
    ),
  );
  app.get("/error", (c) =>
    errorPage(c, c.req.query("error") ?? "", 200, { token: c.req.query("token") ?? "" }),
  );
  // OIDC consent. First-party clients skip it; a client registered without skip_consent lands here.
  app.get("/consent", async (c) => {
    if (!oidcEnabled(c.env)) return c.notFound();
    const known = consentAppFor(
      c.req.query("client_id") ?? "",
      await deps.access(c.env).listLauncherClients(),
    );
    const session = await deps.auth(c.env).api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    return send(
      c,
      authPages.consentPage(authContext(c, ""), {
        name: known?.name ?? null,
        icon: known?.icon ?? null,
        email: session?.user?.email,
      }),
    );
  });
}
