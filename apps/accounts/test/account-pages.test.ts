import { describe, expect, it } from "vitest";
import { hashInviteToken, INVITE_HEADER } from "../src/access";
import { APP_REGISTRY } from "../src/apps";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";

const env = makeEnv();

async function signedIn() {
  const made = makeApp();
  const res = await made.app.request(
    "/api/auth/sign-up/email",
    json({ email: "pupil@example.com", password: "correct horse", name: "Test User" }),
    env,
  );
  expect(res.status).toBe(200);
  return { ...made, cookie: cookieFrom(res) };
}

describe("account home split into focused pages (ENG-32)", () => {
  it.each([
    ["/apps", "Search apps"],
    ["/security", "Where you're signed in"],
    ["/privacy", "Privacy and data"],
    ["/profile", "Profile"],
    ["/access", "What you can do"],
  ])("serves %s to a signed-in user", async (path, marker) => {
    const { app, cookie } = await signedIn();
    const res = await app.request(path, { headers: { cookie } }, env);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(marker);
  });

  it.each(["/apps", "/security", "/privacy", "/profile", "/access"])(
    "sends a signed-out visitor from %s to sign-in and back",
    async (path) => {
      const { app } = makeApp();
      const res = await app.request(path, {}, env);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(`/sign-in?redirect=${encodeURIComponent(path)}`);
    },
  );

  it("links the home page to every section", async () => {
    const { app, cookie } = await signedIn();
    const html = await (await app.request("/", { headers: { cookie } }, env)).text();
    for (const href of ["/apps", "/security", "/profile", "/privacy", "/access"]) {
      expect(html).toContain(`href="${href}"`);
    }
  });

  it("keeps old deep links working", async () => {
    const { app } = makeApp();
    const expected: Record<string, string> = {
      "/account": "/",
      "/security/2fa": "/security#2fa",
      "/security/password": "/security#password",
      "/privacy/delete": "/privacy#delete",
      "/permissions": "/access",
    };
    for (const [from, to] of Object.entries(expected)) {
      const res = await app.request(from, {}, env);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(to);
    }
  });
});

describe("app launcher (ENG-34)", () => {
  it("renders the searchable launcher with pinned and recent, plus install copy", async () => {
    const { app, cookie } = await signedIn();
    const html = await (await app.request("/apps", { headers: { cookie } }, env)).text();
    expect(html).toContain('id="app-search"');
    expect(html).toContain('id="apps-shortcuts"');
    expect(html).toContain("Pinned and recent");
    expect(html).toContain('id="a2hs"');
    expect(html).toContain("Add to home screen");
    expect(html).toContain('id="apps-view-toggle"');
    expect(html).toContain("Request access");
  });

  it("puts the tile grid on Home so an available app is one tap away", async () => {
    const { app, cookie } = await signedIn();
    const html = await (await app.request("/", { headers: { cookie } }, env)).text();
    expect(html).toContain('id="apps-grid"');
    expect(html).toContain("Your apps");
    expect(html).toContain("Tap an app to open it already signed in.");
  });

  it("loads the launcher list from /api/me/apps, for signed-in users only", async () => {
    const { app, cookie } = await signedIn();
    const anon = await app.request("/api/me/apps", {}, env);
    expect(anon.status).toBe(401);
    const res = await app.request("/api/me/apps", { headers: { cookie } }, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      apps: { id: string; name: string; url: string; status: string; locked: boolean }[];
    };
    expect(body.apps.map((a) => a.id)).toEqual(
      expect.arrayContaining(APP_REGISTRY.map((a) => a.id)),
    );
    expect(body.apps.every((a) => a.url.startsWith("https://") && a.status === "Included")).toBe(
      true,
    );
    const html = await (await app.request("/apps", { headers: { cookie } }, env)).text();
    expect(html).toContain('id="apps-grid"');
  });

  it("adds a newly registered SSO client as a tile", async () => {
    const { app, cookie, access } = await signedIn();
    access.launcherClients.push({
      clientId: "journal",
      name: "Journal",
      uri: "https://journal.lifesmartfinance.com",
      icon: "J",
      metadata: { launcher: true, description: "A learner journal." },
    });
    const body = (await (
      await app.request("/api/me/apps", { headers: { cookie } }, env)
    ).json()) as { apps: { id: string; name: string }[] };
    expect(body.apps.some((a) => a.id === "journal" && a.name === "Journal")).toBe(true);
  });

  it("has a well-formed registry", () => {
    const ids = APP_REGISTRY.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of APP_REGISTRY) {
      expect(entry.name).not.toBe("");
      expect(entry.description).not.toBe("");
      expect(entry.url).toMatch(/^https:\/\//);
      if (entry.stagingUrl) {
        expect(entry.stagingUrl).toMatch(/^https:\/\//);
        expect(entry.stagingUrl).not.toBe(entry.url);
      }
      expect(entry.hosts.length).toBeGreaterThan(0);
      expect(entry.hosts.some((re) => re.test(new URL(entry.url).hostname))).toBe(true);
    }
  });

  it("reflects organisation entitlements and queues a request without sending mail", async () => {
    const made = makeApp();
    const inviteEnv = makeEnv({ SIGNUP_MODE: undefined });
    const org = await made.access.orgs.create({
      name: "North School",
      kind: "school",
      entitlements: [
        { toolId: "live", status: "active", seats: 10 },
        {
          toolId: "financial-quiz",
          status: "trial",
          seats: null,
          endsAt: "2027-01-12T00:00:00.000Z",
        },
      ],
    });
    const adminRes = await made.app.request(
      "/api/auth/sign-up/email",
      json({ email: "admin@north.school", password: "correct horse", name: "Admin" }),
      env,
    );
    expect(adminRes.status).toBe(200);
    const adminUser = (made.db.user as { id: string; email: string }[]).find(
      (u) => u.email === "admin@north.school",
    )!;
    made.access.userMeta.set(adminUser.id, {
      email: "admin@north.school",
      legacyAdmin: true,
    });
    await made.access.orgs.addMember(org.id, adminUser.id, "admin", null);
    const token = "launcher-invite";
    await made.access.createInvite({
      email: "teacher@north.school",
      name: "Ms Teacher",
      invitedBy: null,
      tokenHash: await hashInviteToken(token),
      expiresAt: new Date(Date.now() + 60_000),
      organisationId: org.id,
      orgRole: "member",
      principal: "external",
    });
    const created = await made.app.request(
      "/api/auth/sign-up/email",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: ACCOUNTS,
          [INVITE_HEADER]: token,
        },
        body: JSON.stringify({
          email: "teacher@north.school",
          password: "correct horse battery",
          name: "Ms Teacher",
        }),
      },
      inviteEnv,
    );
    expect(created.status).toBe(200);
    const cookie = cookieFrom(created);
    const body = (await (
      await made.app.request("/api/me/apps", { headers: { cookie } }, inviteEnv)
    ).json()) as {
      apps: { id: string; status: string; locked: boolean }[];
      audience: string;
    };
    const byId = Object.fromEntries(body.apps.map((a) => [a.id, a]));
    expect(byId.buzzer?.locked).toBe(false);
    expect(byId.buzzer?.status).toBe("Included");
    expect(byId.quiz?.status).toBe("Trial ends 12 Jan");
    expect(byId.networth?.locked).toBe(true);
    expect(byId.networth?.status).toBe("Not available");
    expect(body.audience).toBe("teacher");
    expect(body.apps[0]?.id).toBe("buzzer");
    const go = await made.app.request("/go/buzzer", { headers: { cookie } }, inviteEnv);
    expect(go.status).toBe(302);
    expect(go.headers.get("location")).toMatch(/lifesmart\.live/);
    const lockedGo = await made.app.request("/go/networth", { headers: { cookie } }, inviteEnv);
    expect(lockedGo.headers.get("location")).toBe("/apps");
    const req = await made.app.request(
      "/api/me/apps/networth/request-access",
      json({}, ACCOUNTS, cookie),
      inviteEnv,
    );
    expect(req.status).toBe(200);
    expect(
      made.access.emails.some((e) => e.template === "access_request" && e.status === "queued"),
    ).toBe(true);
    expect(made.access.auditRows.some((e) => e.action === "app.access.requested")).toBe(true);
  });

  it("opens an available app from Home in one redirect", async () => {
    const { app, cookie } = await signedIn();
    const res = await app.request("/go/home", { headers: { cookie } }, env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://home.lifesmartfinance.com");
  });
});
