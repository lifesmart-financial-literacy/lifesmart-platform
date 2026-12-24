import { describe, expect, it } from "vitest";
import { errorCopy, knownAuthErrorCodes } from "../src/error-copy";
import { page } from "../src/old-pages";
import { cookieFrom, json, makeApp, makeEnv } from "./helpers";

const env = makeEnv();

describe("pages", () => {
  it("serves sign-in with a validated redirect and a strict CSP", async () => {
    const { app } = makeApp();
    const res = await app.request(
      `/sign-in?redirect=${encodeURIComponent("https://home.lifesmartfinance.com/profile")}`,
      {},
      env,
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-redirect="https://home.lifesmartfinance.com/profile"');
    expect(res.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });

  it("drops untrusted redirects", async () => {
    const { app } = makeApp();
    const html = await (await app.request("/sign-up?redirect=https://evil.com/x", {}, env)).text();
    expect(html).not.toContain("evil.com");
    expect(html).toContain('data-redirect="https://accounts.lifesmartfinance.com/"');
  });

  it("escapes HTML in a trusted redirect", async () => {
    const { app } = makeApp();
    const target = 'https://home.lifesmartfinance.com/?q="><script>alert(1)</script>';
    const html = await (
      await app.request(`/sign-in?redirect=${encodeURIComponent(target)}`, {}, env)
    ).text();
    expect(html).not.toContain("<script>alert(1)</script>");
  });

  it("only offers Google when it is configured", async () => {
    const { app } = makeApp();
    expect(await (await app.request("/sign-in", {}, env)).text()).not.toContain("data-google");
    const withGoogle = makeEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" });
    expect(await (await app.request("/sign-in", {}, withGoogle)).text()).toContain("data-google");
  });

  it("redirects / to sign-in when signed out, and serves the client script", async () => {
    const { app } = makeApp();
    const res = await app.request("/", {}, env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/sign-in");
    const js = await app.request("/assets/accounts.js", {}, env);
    expect(js.headers.get("content-type")).toContain("javascript");
  });

  it("lists email log and staff fields in the admin page script", async () => {
    const { app } = makeApp();
    const js = await (await app.request("/assets/admin-emails.js", {}, env)).text();
    const usersJs = await (await app.request("/assets/admin-users.js", {}, env)).text();
    const userJs = await (await app.request("/assets/admin-user.js", {}, env)).text();
    const invitesJs = await (await app.request("/assets/admin-invites.js", {}, env)).text();
    const rolesJs = await (await app.request("/assets/admin-roles.js", {}, env)).text();
    expect(js).toContain("/api/admin/emails");
    expect(usersJs).toContain("/api/admin/users/");
    expect(rolesJs).toContain("/api/admin/roles");
    expect(userJs).toContain("jobTitle");
    expect(usersJs).toContain("employeeType");
    expect(usersJs).toContain("open-invite-users");
    expect(usersJs).toContain("item-card");
    expect(js).toContain("relativeTimeUk");
    expect(invitesJs).toContain("Send a new invite to ");
  });

  it("serves a mobile-first shell with safe-area viewport", async () => {
    const { app } = makeApp();
    const signIn = await (await app.request("/sign-in", {}, env)).text();
    expect(signIn).toContain("viewport-fit=cover");
    expect(signIn).toContain("interactive-widget=resizes-content");
  });

  it("includes per-page meta, Open Graph tags and a favicon set on public pages", async () => {
    const { app } = makeApp();
    const html = await (await app.request("/sign-in", {}, env)).text();
    expect(html).toContain("viewport-fit=cover");
    expect(html).toContain('<meta name="robots" content="index,follow"/>');
    expect(html).toContain(
      '<link rel="canonical" href="https://accounts.lifesmartfinance.com/sign-in"/>',
    );
    expect(html).toContain(
      '<meta property="og:image" content="https://accounts.lifesmartfinance.com/brand/og-image.png"/>',
    );
    expect(html).toContain('<meta property="og:image:width" content="1200"/>');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image"/>');
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"/>');
    expect(html).toContain('<link rel="icon" href="/favicon.ico"');
    expect(html).toContain("/brand/apple-touch-icon.png");
    expect(html).toContain("Sign in · LifeSmart Accounts");
  });

  it("noindexes the admin page chrome and serves brand assets", async () => {
    const { app } = makeApp();
    const favicon = await app.request("/favicon.ico", {}, env);
    expect(favicon.status).toBe(200);
    expect(favicon.headers.get("content-type")).toContain("icon");
    const og = await app.request("/brand/og-image.png", {}, env);
    expect(og.status).toBe(200);
    expect(og.headers.get("content-type")).toBe("image/png");
    const mark = await app.request("/brand/icon-192.png", {}, env);
    expect(mark.status).toBe(200);
    expect(mark.headers.get("content-type")).toBe("image/png");
    const oldMark = await app.request("/brand/favicon.svg", {}, env);
    expect(oldMark.status).toBe(404);
    const manifestRes = await app.request("/manifest.webmanifest", {}, env);
    expect(manifestRes.status).toBe(200);
    const manifest = (await manifestRes.json()) as {
      name: string;
      display: string;
      theme_color: string;
      icons: { sizes: string; purpose: string }[];
      shortcuts?: { url: string }[];
    };
    expect(manifest.name).toBe("LifeSmart Accounts");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toBe("#e7f1ea");
    expect(manifest.shortcuts?.map((s) => s.url)).toEqual(
      expect.arrayContaining([
        "https://accounts.lifesmartfinance.com/go/buzzer",
        "https://accounts.lifesmartfinance.com/go/networth",
        "https://accounts.lifesmartfinance.com/go/spzero",
      ]),
    );
    const sizes = manifest.icons.map((i) => i.sizes + ":" + i.purpose).sort();
    expect(sizes).toContain("192x192:any");
    expect(sizes).toContain("512x512:maskable");
  });

  it("sets the right autofill and keyboard for each field", async () => {
    const { app } = makeApp();
    const signIn = await (await app.request("/sign-in", {}, env)).text();
    expect(signIn).toContain('autocomplete="username webauthn"');
    expect(signIn).toContain('autocomplete="current-password"');
    expect(signIn).toContain('autocomplete="one-time-code"');
    expect(signIn).not.toContain("LifeSmart Home users");
    const signUp = await (await app.request("/sign-up", {}, env)).text();
    expect(signUp).toContain('autocomplete="new-password"');
  });

  it("puts passkeys first, then Google, then email", async () => {
    const { app } = makeApp();
    const google = makeEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" });
    const html = await (await app.request("/sign-in", {}, google)).text();
    const at = ["data-passkey", "data-google", 'data-form="sign-in"'].map((s) => html.indexOf(s));
    expect(at.every((i) => i > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it("tells people what to do when the confirmation email is late", async () => {
    const { app } = makeApp();
    const check = await (await app.request("/check-email?email=a%40b.com", {}, env)).text();
    expect(check).toContain("https://mail.google.com");
    expect(check).toContain("https://outlook.office.com");
    expect(check).toContain("spam or junk folder");
    expect(check).toContain('data-resend="a@b.com"');
    expect(check).toContain("Wrong address?");
  });

  it("only returns to a trusted app after signing out", async () => {
    const { app } = makeApp();
    const page = async (query: string) => (await app.request(`/sign-out${query}`, {}, env)).text();
    expect(await page("")).toContain('data-sign-out="stay"');
    expect(await page("?redirect=https://evil.com")).toContain('data-sign-out="stay"');
    expect(await page("?redirect=https://home.lifesmartfinance.com/")).toContain(
      'data-sign-out="return"',
    );
  });

  it("lets browsers keep fingerprinted assets for good, and other copies briefly", async () => {
    const { app } = makeApp();
    const html = await (await app.request("/sign-in", {}, env)).text();
    const [, url] = html.match(/href="(\/assets\/styles\.css\?v=[0-9a-f]+)"/)!;
    const current = await app.request(url!, {}, env);
    expect(current.headers.get("content-type")).toContain("text/css");
    expect(current.headers.get("cache-control")).toContain("immutable");
    const stale = await app.request("/assets/styles.css?v=old", {}, env);
    expect(stale.headers.get("cache-control")).not.toContain("immutable");
  });

  it("answers health checks", async () => {
    const { app } = makeApp();
    expect(await (await app.request("/api/health", {}, env)).json()).toEqual({
      ok: true,
      service: "accounts",
    });
  });
});

describe("account pages (ENG-32)", () => {
  async function signedIn() {
    const { app } = makeApp();
    const res = await app.request(
      "/api/auth/sign-up/email",
      json({ email: "pupil@example.com", password: "correct horse", name: "Test User" }),
      env,
    );
    expect(res.status).toBe(200);
    return { app, cookie: cookieFrom(res) };
  }

  it("keeps home free of security settings and raw permission keys", async () => {
    const { app, cookie } = await signedIn();
    const html = await (await app.request("/", { headers: { cookie } }, env)).text();
    expect(html).toContain("Hi, Test");
    expect(html).toContain('id="apps-grid"');
    expect(html).toContain('id="welcome-checklist"');
    expect(html).toContain('href="/security"');
    expect(html).not.toContain('id="password-form"');
    expect(html).not.toContain('id="delete-form"');
    expect(html).not.toContain("accounts.users.view");
    expect(html).not.toContain("Effective permissions");
    expect(html).not.toContain('href="/sign-out"');
  });

  it("puts password, sessions and 2FA on security, and sign out on profile", async () => {
    const { app, cookie } = await signedIn();
    const security = await (await app.request("/security", { headers: { cookie } }, env)).text();
    expect(security).toContain('id="password"');
    expect(security).toContain('id="2fa"');
    expect(security).toContain('id="sessions"');
    expect(security).toContain('id="sign-out-others"');
    expect(security).toContain("Connected apps");
    expect(security).toContain("Sign out this device");
    expect(security).toContain('class="skeleton"');
    expect(security).not.toContain("Effective permissions");
    const profile = await (await app.request("/profile", { headers: { cookie } }, env)).text();
    expect(profile).toContain('id="sign-out-here"');
    expect(profile).toContain('id="account-confirm"');
    expect(profile).not.toContain('href="/sign-out"');
    const privacy = await (await app.request("/privacy", { headers: { cookie } }, env)).text();
    expect(privacy).toContain('id="delete"');
    expect(privacy).toContain('id="consents"');
    const access = await (await app.request("/access", { headers: { cookie } }, env)).text();
    expect(access).toContain("What you can do");
    expect(access).not.toContain("Effective permissions");
    expect(access).not.toContain("accounts.users.view");
  });

  it("docks Home, Apps, Security and Profile, with Admin only for staff", async () => {
    const { app, cookie } = await signedIn();
    const html = await (await app.request("/", { headers: { cookie } }, env)).text();
    expect(html).toMatch(
      /<nav class="dock" aria-label="Account">[\s\S]*Home[\s\S]*Apps[\s\S]*Security[\s\S]*Profile/,
    );
    expect(html).not.toMatch(/<nav class="dock"[\s\S]*Sign out/);
    expect(html).not.toContain(">Admin</span>");
    expect(html).toContain('class="app-who"');
    expect(html).toContain("app-who-name");
  });
});

describe("admin and account mobile nav (ENG-24)", () => {
  it("puts More in the admin dock, groups the sheet, and keeps Invite in the users header", () => {
    const html = page("admin", {
      redirect: "/",
      google: false,
      name: "Ada Lovelace",
      email: "ada@example.com",
    });
    const users = page("admin", {
      redirect: "/",
      google: false,
      name: "Ada Lovelace",
      email: "ada@example.com",
      adminSection: "users",
    });
    expect(html).toContain('id="dock-more"');
    expect(html).not.toContain('id="open-more"');
    expect(html).not.toContain('id="fab-invite"');
    expect(users).not.toContain('id="fab-invite"');
    expect(users).toContain('id="open-invite-users"');
    expect(html).toContain('class="more-heading">People');
    expect(html).toContain('class="more-heading">Access');
    expect(html).toContain('class="more-heading">System');
    expect(html).toContain('id="more-emails-badge"');
    expect(html).toContain('id="dock-invites-badge"');
    expect(html).toContain('class="app-who"');
    expect(html).toContain("Ada");
    const dock = html.match(/<nav class="dock" aria-label="Admin">[\s\S]*?<\/nav>/)?.[0] ?? "";
    expect(dock).toMatch(/Home[\s\S]*Users[\s\S]*Invites[\s\S]*Organisations[\s\S]*More/);
    expect(dock).not.toContain("Sign out");
    expect(dock.match(/<a href="\/admin\/roles"/)?.[0] ?? "").toBeTruthy();
    expect(dock).toContain('class="rail-only"');
  });
});

describe("consent, expired invite and error pages (ENG-23)", () => {
  it("names a registered app and never shows its raw client id", async () => {
    const { app } = makeApp();
    const oidc = makeEnv({ OIDC_PROVIDER_ENABLED: "true" });
    const signUp = await app.request(
      "/api/auth/sign-up/email",
      json({ email: "name@school.org", password: "correct horse", name: "N" }),
      oidc,
    );
    const html = await (
      await app.request(
        "/consent?client_id=buzzer",
        { headers: { cookie: cookieFrom(signUp) } },
        oidc,
      )
    ).text();
    expect(html).toContain("Buzzer wants to sign you in");
    expect(html).toContain("<strong>name@school.org</strong>");
    expect(html).toContain('data-consent="allow"');
    expect(html).toContain('data-consent="deny"');
    expect(html).not.toContain(">buzzer<");
  });

  it("warns on an unknown app without using the client id as the name", async () => {
    const { app } = makeApp();
    const oidc = makeEnv({ OIDC_PROVIDER_ENABLED: "true" });
    const html = await (await app.request("/consent?client_id=test", {}, oidc)).text();
    expect(html).toContain("Unknown app wants to sign you in");
    expect(html).toContain("Only continue if you started this sign-in yourself");
    expect(html).not.toContain("<strong>test</strong>");
  });

  it("maps every known Better Auth error code to human copy and a next step", () => {
    const codes = knownAuthErrorCodes();
    expect(codes.length).toBeGreaterThan(20);
    for (const code of codes) {
      const copy = errorCopy(code);
      expect(copy.title.length).toBeGreaterThan(3);
      expect(copy.body.length).toBeGreaterThan(10);
      expect(Boolean(copy.action || copy.showInviteRequest)).toBe(true);
    }
    expect(errorCopy("ACCESS_DENIED").title).toBe("Sign-in cancelled");
    expect(errorCopy("ACCESS_DENIED").action?.label).toBe("Sign in");
    expect(errorCopy("invite_expired").showInviteRequest).toBe(true);
  });

  it("gives every error page one main action", async () => {
    const { app } = makeApp();
    const cancelled = await (await app.request("/error?error=access_denied", {}, env)).text();
    expect(cancelled).toContain("You cancelled signing in");
    expect((cancelled.match(/btn-primary/g) ?? []).length).toBe(1);
    const expired = await (
      await app.request("/error?error=invite_invalid&token=expired-token", {}, env)
    ).text();
    expect(expired).toContain("Ask for a new invite");
    expect(expired).toContain('data-token="expired-token"');
    expect(expired).toContain("I already have an account");
    expect((expired.match(/btn-primary/g) ?? []).length).toBe(1);
  });

  it("records an invite request without sending mail when email is off", async () => {
    const { app, access } = makeApp();
    access.userMeta.set("admin-1", {
      email: "staff@lifesmartfinance.com",
      legacyAdmin: true,
    });
    const res = await app.request(
      "/api/invite-request",
      json({ email: "name@school.org", token: "x" }),
      env,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, notified: 1 });
    expect(access.emails).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          toEmail: "staff@lifesmartfinance.com",
          template: "invite_request",
          status: "queued",
          meta: expect.objectContaining({ dryRun: true }),
        }),
      ]),
    );
  });
});
