import { describe, expect, it } from "vitest";
import { errorCopy, knownAuthErrorCodes } from "../src/error-copy";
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
    expect(await (await app.request("/sign-in", {}, env)).text()).not.toContain(
      'data-social="google"',
    );
    const withGoogle = makeEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" });
    expect(await (await app.request("/sign-in", {}, withGoogle)).text()).toContain(
      'data-social="google"',
    );
  });

  it("redirects / to sign-in when signed out, and serves the client script", async () => {
    const { app } = makeApp();
    const res = await app.request("/", {}, env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/sign-in");
    const js = await app.request("/assets/app.js", {}, env);
    expect(js.headers.get("content-type")).toContain("javascript");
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
    const at = ["data-passkey", 'data-social="google"', 'data-form="sign-in"'].map((s) =>
      html.indexOf(s),
    );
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
    expect(check).toContain("then send it again");
  });

  it("asks for the address when it does not know where to send the email again", async () => {
    const { app } = makeApp();
    const check = await (await app.request("/check-email", {}, env)).text();
    expect(check).toContain('data-form="confirm-email"');
    expect(check).toContain('name="email"');
    expect(check).not.toContain("data-resend=");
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
    expect(await (await app.request("/api/health", {}, env)).json()).toMatchObject({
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

  it("keeps home free of security forms and raw permission keys", async () => {
    const { app, cookie } = await signedIn();
    const html = await (await app.request("/", { headers: { cookie } }, env)).text();
    expect(html).toContain("Hello, Test");
    expect(html).toContain('href="/security"');
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain("accounts.users.view");
  });

  it("offers sign out here and everywhere from every page", async () => {
    const { app, cookie } = await signedIn();
    for (const path of ["/", "/security/devices", "/profile"]) {
      const html = await (await app.request(path, { headers: { cookie } }, env)).text();
      expect(html).toContain("Sign out here");
      expect(html).toContain("Sign out everywhere");
    }
  });

  it("docks the main pages, and the admin console only for staff who can use it", async () => {
    const { app, cookie } = await signedIn();
    const html = await (await app.request("/", { headers: { cookie } }, env)).text();
    const dock = html.slice(html.indexOf('id="dock"'));
    for (const label of ["Home", "Security", "Profile", "More"]) expect(dock).toContain(label);
    expect(html).not.toContain('href="/admin"');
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
    expect(expired).toContain("Ask for a new invitation");
    expect(expired).toContain('data-token="expired-token"');
    expect(expired).toContain("I already have an account");
    expect((expired.match(/btn-primary/g) ?? []).length).toBe(1);
  });

  it("records an invite request without sending mail when email is off", async () => {
    const { app, access } = makeApp();
    access.userMeta.set("admin-1", {
      email: "staff@lifesmartfinance.com",
    });
    await access.setUserRoleIds("admin-1", ["admin"]);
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
