import { describe, expect, it } from "vitest";
import { makeApp, makeEnv } from "./helpers";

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
    expect(await (await app.request("/sign-in", {}, env)).text()).not.toContain('id="google"');
    const withGoogle = makeEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" });
    expect(await (await app.request("/sign-in", {}, withGoogle)).text()).toContain('id="google"');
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
    const js = await (await app.request("/assets/admin.js", {}, env)).text();
    expect(js).toContain("/api/admin/emails");
    expect(js).toContain("/api/admin/users/");
    expect(js).toContain("/api/admin/roles");
    expect(js).toContain("jobTitle");
    expect(js).toContain("employeeType");
    expect(js).toContain("Effective permissions");
    expect(js).toContain("fab-invite");
    expect(js).toContain("item-card");
  });

  it("serves a mobile-first shell with safe-area viewport", async () => {
    const { app } = makeApp();
    const signIn = await (await app.request("/sign-in", {}, env)).text();
    expect(signIn).toContain("viewport-fit=cover");
    expect(signIn).toContain('body class="auth"');
    expect(signIn).toContain("--safe-top");
  });

  it("answers health checks", async () => {
    const { app } = makeApp();
    expect(await (await app.request("/api/health", {}, env)).json()).toEqual({
      ok: true,
      service: "accounts",
    });
  });
});
