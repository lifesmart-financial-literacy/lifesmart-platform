import { describe, expect, it, vi } from "vitest";
import { memoryAccessStore, signupDecision, hashInviteToken, inviteStatus } from "../src/access";
import { ADMIN_RATE_LIMIT } from "../src/admin";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";

// Restricted sign-up (SIGNUP_MODE unset = invite-only), invites, admin area.
const invite = makeEnv({ SIGNUP_MODE: undefined, RESEND_API_KEY: "re_test" });
const open = makeEnv({ RESEND_API_KEY: "re_test" });

function mailbox() {
  const sent: { to: string[]; subject: string; text: string; html: string }[] = [];
  let n = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://api.resend.com/emails") {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: "re_" + String(++n) }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const lastLink = () => /https?:\/\/\S+/.exec(sent[sent.length - 1]?.text ?? "")?.[0] ?? "";
  return { sent, fetchImpl, lastLink };
}

type Users = {
  id: string;
  email: string;
  role?: string;
  emailVerified: boolean;
  banned?: boolean;
}[];

async function setup() {
  const box = mailbox();
  const made = makeApp(box.fetchImpl);
  const { app, db } = made;
  // Staff account: created while sign-up was open, then made admin (like the CLI does).
  const res = await app.request(
    "/api/auth/sign-up/email",
    json({ email: "staff@lifesmartfinance.com", password: "correct horse battery", name: "Staff" }),
    open,
  );
  expect(res.status).toBe(200);
  for (const u of db.user as Users) if (u.email === "staff@lifesmartfinance.com") u.role = "admin";
  const signIn = await app.request(
    "/api/auth/sign-in/email",
    json({ email: "staff@lifesmartfinance.com", password: "correct horse battery" }),
    invite,
  );
  const admin = cookieFrom(signIn);
  return { ...made, box, admin };
}

const signUp = (
  app: ReturnType<typeof makeApp>["app"],
  email: string,
  headers: Record<string, string> = {},
) =>
  app.request(
    "/api/auth/sign-up/email",
    {
      method: "POST",
      headers: { "content-type": "application/json", origin: ACCOUNTS, ...headers },
      body: JSON.stringify({ email, password: "correct horse battery", name: "New Person" }),
    },
    invite,
  );

describe("restricted sign-up", () => {
  it("refuses an uninvited email sign-up and creates nothing", async () => {
    const { app, db } = makeApp();
    const res = await signUp(app, "stranger@example.com");
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "INVITE_REQUIRED" });
    expect((db.user as Users).some((u) => u.email === "stranger@example.com")).toBe(false);
  });

  it("lets anyone sign up when SIGNUP_MODE is open", async () => {
    const { app } = makeApp();
    const res = await app.request(
      "/api/auth/sign-up/email",
      json({ email: "anyone@example.com", password: "correct horse battery", name: "A" }),
      open,
    );
    expect(res.status).toBe(200);
  });

  it("keeps existing users signing in", async () => {
    const { app } = makeApp();
    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "existing@example.com", password: "correct horse battery", name: "E" }),
      open,
    );
    const res = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "existing@example.com", password: "correct horse battery" }),
      invite,
    );
    expect(res.status).toBe(200);
  });

  it("still migrates legacy Home users on first sign-in", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ localId: "fb-uid", email: "home@example.com", displayName: "Home" }),
    );
    const { app } = makeApp(fetchImpl as unknown as typeof fetch);
    const env = makeEnv({
      SIGNUP_MODE: undefined,
      LEGACY_FIREBASE_PROJECT_ID: "lifesmart-home",
      LEGACY_FIREBASE_WEB_API_KEY: "public-web-key",
    });
    const res = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "home@example.com", password: "legacy pass" }),
      env,
    );
    expect(res.status).toBe(200);
  });

  it("decides Google (callback) sign-ups by pending invite or allowed domain", async () => {
    const store = memoryAccessStore();
    const env = makeEnv({ SIGNUP_MODE: "invite" });
    const path = "/callback/:id";
    expect(await signupDecision(store, env, { email: "g@example.com", path })).toEqual({
      ok: false,
      code: "INVITE_REQUIRED",
    });
    await store.createInvite({
      email: "g@example.com",
      name: null,
      invitedBy: null,
      tokenHash: await hashInviteToken("t"),
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect((await signupDecision(store, env, { email: "G@example.com", path })).ok).toBe(true);
    await store.addDomain("school.org.uk", null, null);
    expect((await signupDecision(store, env, { email: "x@school.org.uk", path })).ok).toBe(true);
    // An invite only counts for its own email via a callback, never for email sign-up without the link.
    expect(
      (await signupDecision(store, env, { email: "g@example.com", path: "/sign-up/email" })).ok,
    ).toBe(false);
  });

  it("blocks Better Auth's admin routes over HTTP", async () => {
    const { app, admin } = await setup();
    const res = await app.request(
      "/api/auth/admin/list-users",
      { headers: { cookie: admin } },
      invite,
    );
    expect(res.status).toBe(404);
  });
});

describe("invites", () => {
  it("emails a branded invite whose link prefills the form and creates a confirmed account", async () => {
    const { app, admin, box, access, db } = await setup();
    const res = await app.request(
      "/api/admin/invites",
      json(
        {
          email: "Teacher@School.org",
          name: "Ms Teacher",
          jobTitle: "Teacher",
          employeeType: "full-time",
        },
        ACCOUNTS,
        admin,
      ),
      invite,
    );
    expect(res.status).toBe(201);
    const mail = box.sent[box.sent.length - 1];
    expect(mail).toMatchObject({
      to: ["teacher@school.org"],
      subject: "You're invited to LifeSmart",
    });
    expect(mail?.html).toContain("Set up your account");
    const link = new URL(box.lastLink());
    expect(link.pathname).toBe("/invite");
    const token = link.searchParams.get("token")!;

    const form = await (await app.request(`/invite?token=${token}`, {}, invite)).text();
    expect(form).toContain('value="teacher@school.org"');
    expect(form).toContain('value="Ms Teacher"');
    expect(form).toContain("readonly");

    // Without the link the same email is still refused.
    expect((await signUp(app, "teacher@school.org")).status).toBe(403);
    const created = await signUp(app, "teacher@school.org", { "x-lifesmart-invite": token });
    expect(created.status).toBe(200);
    const user = (db.user as Users).find((u) => u.email === "teacher@school.org");
    expect(user?.emailVerified).toBe(true);
    // Already confirmed by the invite link, so no "confirm your email" message follows.
    // A branded welcome email is sent when the invite is accepted (onboarding.welcomeEmail).
    await new Promise((r) => setTimeout(r, 20));
    expect(
      box.sent.filter((m) => m.to?.includes("teacher@school.org")).map((m) => m.subject),
    ).toEqual(["You're invited to LifeSmart", "Welcome to LifeSmart, New"]);
    expect(inviteStatus(access.invites[0]!)).toBe("accepted");
    expect(access.invites[0]).toMatchObject({ jobTitle: "Teacher", employeeType: "full-time" });
    expect(
      access.emails.some((e) => e.toEmail === "teacher@school.org" && e.template === "invite"),
    ).toBe(true);
    expect(
      access.emails.some((e) => e.toEmail === "teacher@school.org" && e.template === "welcome"),
    ).toBe(true);
    expect(access.staff.get(user!.id)).toMatchObject({
      jobTitle: "Teacher",
      employeeType: "full-time",
    });
    expect((await app.request(`/invite?token=${token}`, {}, invite)).status).toBe(410);
    expect(access.auditRows.map((a) => a.action)).toEqual(
      expect.arrayContaining(["invite.created", "account.created"]),
    );
  });

  it("lets an admin set a staff profile without changing the permission role", async () => {
    const { app, admin, access, db } = await setup();
    // Use the admin themselves if setup only created the admin - create a user via invite?
    // setup() creates an admin; list users or sign up open? invite env is invite-only.
    // We'll update the admin's own staff details (allowed).
    const me = (db.user as { id: string; email: string }[]).find(
      (u) => u.email === "staff@lifesmartfinance.com",
    )!;
    const res = await app.request(
      `/api/admin/users/${me.id}/staff`,
      json(
        { jobTitle: "Full Stack Software Developer", employeeType: "full-time" },
        ACCOUNTS,
        admin,
      ),
      invite,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      jobTitle: "Full Stack Software Developer",
      employeeType: "full-time",
    });
    expect(access.staff.get(me.id)).toMatchObject({
      jobTitle: "Full Stack Software Developer",
      employeeType: "full-time",
    });
    expect(access.auditRows.map((a) => a.action)).toContain("staff.updated");
    const users = (await (
      await app.request("/api/admin/users", { headers: { cookie: admin } }, invite)
    ).json()) as {
      users: { id: string; role: string; jobTitle: string | null; employeeType: string | null }[];
    };
    expect(users.users.find((u) => u.id === me.id)).toMatchObject({
      role: "admin",
      jobTitle: "Full Stack Software Developer",
      employeeType: "full-time",
    });
    const bad = await app.request(
      `/api/admin/users/${me.id}/staff`,
      json({ jobTitle: "X", employeeType: "interns" }, ACCOUNTS, admin),
      invite,
    );
    expect(bad.status).toBe(400);
  });

  it("refuses an invite token used for a different email", async () => {
    const { app, admin, box } = await setup();
    await app.request(
      "/api/admin/invites",
      json({ email: "a@example.com" }, ACCOUNTS, admin),
      invite,
    );
    const token = new URL(box.lastLink()).searchParams.get("token")!;
    const res = await signUp(app, "b@example.com", { "x-lifesmart-invite": token });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "INVITE_INVALID" });
  });

  it("resend replaces the link; revoke stops it", async () => {
    const { app, admin, box, access } = await setup();
    await app.request(
      "/api/admin/invites",
      json({ email: "r@example.com" }, ACCOUNTS, admin),
      invite,
    );
    const first = new URL(box.lastLink()).searchParams.get("token")!;
    const id = access.invites[0]!.id;
    const resent = await app.request(
      `/api/admin/invites/${id}/resend`,
      json({}, ACCOUNTS, admin),
      invite,
    );
    expect(resent.status).toBe(200);
    const second = new URL(box.lastLink()).searchParams.get("token")!;
    expect(second).not.toBe(first);
    expect((await app.request(`/invite?token=${first}`, {}, invite)).status).toBe(410);
    expect((await app.request(`/invite?token=${second}`, {}, invite)).status).toBe(200);
    const revoked = await app.request(
      `/api/admin/invites/${id}/revoke`,
      json({}, ACCOUNTS, admin),
      invite,
    );
    expect(revoked.status).toBe(200);
    expect((await app.request(`/invite?token=${second}`, {}, invite)).status).toBe(410);
    expect((await signUp(app, "r@example.com", { "x-lifesmart-invite": second })).status).toBe(403);
  });

  it("won't invite an email that already has an account", async () => {
    const { app, admin } = await setup();
    const res = await app.request(
      "/api/admin/invites",
      json({ email: "staff@lifesmartfinance.com" }, ACCOUNTS, admin),
      invite,
    );
    expect(res.status).toBe(409);
  });
});

describe("admin area", () => {
  it("is staff-only, same-origin and rate limited", async () => {
    const { app, admin } = await setup();
    expect((await app.request("/api/admin/users", {}, invite)).status).toBe(401);
    // A normal user (allowed domain sign-up) is refused.
    await app.request(
      "/api/admin/domains",
      json({ domain: "school.org.uk" }, ACCOUNTS, admin),
      invite,
    );
    const s = await signUp(app, "pupil@school.org.uk");
    expect(s.status).toBe(200);
    const pupil = cookieFrom(s);
    expect(
      (await app.request("/api/admin/users", { headers: { cookie: pupil } }, invite)).status,
    ).toBe(403);
    expect((await app.request("/admin", { headers: { cookie: pupil } }, invite)).status).toBe(403);
    // Cross-site POST refused even with an admin cookie.
    const cross = await app.request(
      "/api/admin/domains",
      json({ domain: "evil.com" }, "https://home.lifesmartfinance.com", admin),
      invite,
    );
    expect(cross.status).toBe(403);
    // Rate limit (per admin per minute, counted from the audit log).
    let last = 0;
    for (let i = 0; i <= ADMIN_RATE_LIMIT; i++) {
      last = (
        await app.request(
          "/api/admin/domains",
          json({ domain: `d${i}.org` }, ACCOUNTS, admin),
          invite,
        )
      ).status;
    }
    expect(last).toBe(429);
  });

  it("lists users, disables (signs out, blocks sign-in) and re-enables them", async () => {
    const { app, admin } = await setup();
    await app.request(
      "/api/admin/domains",
      json({ domain: "school.org.uk" }, ACCOUNTS, admin),
      invite,
    );
    const s = await signUp(app, "kid@school.org.uk");
    const kid = cookieFrom(s);
    const list = (await (
      await app.request("/api/admin/users?q=kid", { headers: { cookie: admin } }, invite)
    ).json()) as {
      users: { id: string; email: string; disabled: boolean }[];
    };
    expect(list.users.map((u) => u.email)).toEqual(["kid@school.org.uk"]);
    const id = list.users[0]!.id;
    expect(
      (
        await app.request(
          `/api/admin/users/${id}/disable`,
          json({ reason: "Left school" }, ACCOUNTS, admin),
          invite,
        )
      ).status,
    ).toBe(200);
    // Signed out everywhere (the 5-minute cookie cache aside, which the Firebase bridge skips).
    const session = await app.request(
      "/api/auth/get-session?disableCookieCache=true",
      { headers: { cookie: kid } },
      invite,
    );
    expect(await session.json()).toBeNull();
    const blocked = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "kid@school.org.uk", password: "correct horse battery" }),
      invite,
    );
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ code: "BANNED_USER" });
    expect(
      (await app.request(`/api/admin/users/${id}/enable`, json({}, ACCOUNTS, admin), invite))
        .status,
    ).toBe(200);
    const again = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "kid@school.org.uk", password: "correct horse battery" }),
      invite,
    );
    expect(again.status).toBe(200);
  });

  it("won't let an admin disable themselves, and records an audit trail", async () => {
    const { app, admin, db, access } = await setup();
    const me = (db.user as (Users[number] & { id: string })[]).find((u) => u.role === "admin")!;
    const res = await app.request(
      `/api/admin/users/${me.id}/disable`,
      json({}, ACCOUNTS, admin),
      invite,
    );
    expect(res.status).toBe(400);
    await app.request(
      "/api/admin/domains",
      json({ domain: "school.org.uk", note: "Pilot" }, ACCOUNTS, admin),
      invite,
    );
    await app.request("/api/admin/domains/school.org.uk/remove", json({}, ACCOUNTS, admin), invite);
    const audit = (await (
      await app.request("/api/admin/audit", { headers: { cookie: admin } }, invite)
    ).json()) as {
      entries: { action: string; actorEmail: string; target: string }[];
    };
    expect(audit.entries.slice(0, 2)).toMatchObject([
      {
        action: "domain.removed",
        actorEmail: "staff@lifesmartfinance.com",
        target: "school.org.uk",
      },
      { action: "domain.added", target: "school.org.uk" },
    ]);
    expect(access.auditRows.length).toBeGreaterThan(0);
  });
});

describe("account pages", () => {
  it("serves friendly error pages, the admin page and fonts", async () => {
    const { app, admin } = await setup();
    const err = await (await app.request("/error?error=INVITE_REQUIRED", {}, invite)).text();
    expect(err).toContain("You need an invitation");
    const expired = await (await app.request("/invite?token=nope", {}, invite)).text();
    expect(expired).toContain("This invitation has expired");
    expect(expired).toContain("Ask for a new invite");
    expect(expired).toContain("I already have an account");
    expect(expired).not.toMatch(/class="btn btn-primary"[^>]*>Sign in</);
    expect((await app.request("/admin", {}, invite)).status).toBe(302);
    const page = await app.request("/admin", { headers: { cookie: admin } }, invite);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Invite someone");
    const font = await app.request("/assets/fonts/hanken-grotesk-400.woff2", {}, invite);
    expect(font.headers.get("content-type")).toBe("font/woff2");
    expect((await font.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    const acct = await (await app.request("/", { headers: { cookie: admin } }, invite)).text();
    expect(acct).toContain('href="/admin"');
    expect(acct).toContain('href="/apps"');
    expect(acct).toContain('href="/security"');
    expect(acct).toContain('href="/profile"');
    expect(acct).toContain('href="/privacy"');
    const security = await (
      await app.request("/security", { headers: { cookie: admin } }, invite)
    ).text();
    expect(security).toContain("Where you're signed in");
    expect(security).not.toContain("Effective permissions");
    const accessPage = await (
      await app.request("/access", { headers: { cookie: admin } }, invite)
    ).text();
    expect(accessPage).toContain("Effective permissions");
    expect(accessPage).toContain("accounts.users.view");
  });

  it("shows the invite-only note, consent and 'Continue to' on sign-up", async () => {
    const { app } = makeApp();
    const html = await (
      await app.request(
        `/sign-up?redirect=${encodeURIComponent("https://networthtool.lifesmartfinance.com/")}`,
        {},
        invite,
      )
    ).text();
    expect(html).toContain("LifeSmart accounts are by invitation");
    expect(html).toContain('name="consent"');
    expect(html).toContain("https://lifesmartfinance.com/privacy");
    expect(html).toContain("Net Worth Tool");
    expect(html).toContain('data-meter="f-password-meter"');
  });

  it("only continues to trusted places from the check-email page", async () => {
    const { app } = makeApp();
    const html = await (
      await app.request("/check-email?email=a%40b.com&continue=https%3A%2F%2Fevil.com", {}, invite)
    ).text();
    expect(html).not.toContain("evil.com");
    expect(html).toContain("a@b.com");
  });

  it("lists linked apps for the signed-in user", async () => {
    const { app, admin, access, db } = await setup();
    const me = (db.user as { id: string; role?: string }[]).find((u) => u.role === "admin")!;
    access.firebaseApps.set(me.id, [
      { id: "lifesmart-home", name: "LifeSmart Home", kind: "firebase" },
    ]);
    const res = await app.request("/api/me/apps", { headers: { cookie: admin } }, invite);
    const body = (await res.json()) as { linked: unknown[]; apps: unknown[] };
    expect(body.linked).toEqual([
      { id: "lifesmart-home", name: "LifeSmart Home", kind: "firebase" },
    ]);
    expect(Array.isArray(body.apps)).toBe(true);
  });
});
