import { describe, expect, it } from "vitest";
import { memoryAccessStore } from "../src/access";
import {
  appsForPermissions,
  clampInviteExpiryDays,
  inviteNeedsReminder,
  parseOnboardingPatch,
  parseResourceLinks,
  renderWelcomeMail,
  shouldSweepReminders,
} from "../src/onboarding";
import { afterInvitedSignup, sendTestWelcomeEmail } from "../src/onboarding-flow";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";
import { templateFromSubject } from "../src/email";

const open = makeEnv({
  RESEND_API_KEY: "re_test",
  EMAIL_FROM: "LifeSmart <accounts@lifesmartfinance.com>",
});
const inviteEnv = makeEnv({
  SIGNUP_MODE: undefined,
  RESEND_API_KEY: "re_test",
  EMAIL_FROM: "LifeSmart <accounts@lifesmartfinance.com>",
});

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
  return { sent, fetchImpl };
}

describe("welcome email rendering", () => {
  it("renders HTML and plain text with brand, apps, resources and no em dashes", () => {
    const mail = renderWelcomeMail({
      to: "delivered@resend.dev",
      name: "Ada Lovelace",
      roleNames: ["Staff"],
      permissions: ["buzzer.sessions.run", "accounts.users.view"],
      resourceLinks: [{ label: "Staff handbook", url: "https://lifesmartfinance.com/handbook" }],
      accountsUrl: ACCOUNTS,
    });
    expect(mail.template).toBe("welcome");
    expect(mail.subject).toBe("Welcome to LifeSmart, Ada");
    expect(mail.html).toContain("LifeSmart");
    expect(mail.html).toContain("/brand/icon-192.png");
    expect(mail.html).toContain("Buzzer");
    expect(mail.html).toContain("Staff handbook");
    expect(mail.html).toContain("prefers-color-scheme: dark");
    expect(mail.text).toContain("Open your account:");
    expect(mail.text).toContain("Buzzer:");
    expect(mail.html + mail.text).not.toContain(String.fromCharCode(0x2014));
    expect(templateFromSubject(mail.subject)).toBe("welcome");
  });

  it("marks test sends clearly", () => {
    const mail = renderWelcomeMail({
      to: "delivered@resend.dev",
      name: null,
      roleNames: ["Admin"],
      permissions: ["accounts.onboarding.manage"],
      resourceLinks: [],
      accountsUrl: ACCOUNTS,
      test: true,
    });
    expect(mail.subject).toBe("[Test] Welcome to LifeSmart");
  });
});

describe("onboarding settings helpers", () => {
  it("clamps expiry days and parses resource links", () => {
    expect(clampInviteExpiryDays(0)).toBe(1);
    expect(clampInviteExpiryDays(120)).toBe(90);
    expect(
      parseResourceLinks([
        { label: "A", url: "https://example.com" },
        { label: "", url: "x" },
      ]),
    ).toEqual([{ label: "A", url: "https://example.com" }]);
    const patch = parseOnboardingPatch({
      welcomeEmail: false,
      inviteExpiryDays: 14,
      resourceLinks: [{ label: "Policy", url: "https://lifesmartfinance.com/privacy" }],
    });
    expect(patch.welcomeEmail).toBe(false);
    expect(patch.inviteExpiryDays).toBe(14);
    expect(patch.resourceLinks?.[0]?.label).toBe("Policy");
  });

  it("maps permissions to the apps directory", () => {
    const apps = appsForPermissions(["fq.admin", "analytics.view"]);
    expect(apps.map((a) => a.id)).toEqual(
      expect.arrayContaining(["home", "financial-quiz", "analytics"]),
    );
    expect(apps.map((a) => a.id)).not.toContain("buzzer");
  });

  it("gates reminder sweeps by cooldown", () => {
    const now = Date.now();
    expect(
      shouldSweepReminders(
        { ...memoryDefaults(), inviteReminders: true, remindersLastSweepAt: null },
        now,
      ),
    ).toBe(true);
    expect(
      shouldSweepReminders(
        {
          ...memoryDefaults(),
          inviteReminders: true,
          remindersLastSweepAt: new Date(now - 60_000),
        },
        now,
      ),
    ).toBe(false);
    expect(
      inviteNeedsReminder({
        createdAt: new Date(now - 3 * 86400000),
        expiresAt: new Date(now + 86400000),
        lastRemindedAt: null,
      }),
    ).toBe(true);
  });
});

function memoryDefaults() {
  return {
    welcomeEmail: true,
    checklist: true,
    appsDirectory: true,
    adminNotification: true,
    inviteReminders: true,
    inviteExpiry: true,
    inviteExpiryDays: 7,
    resourceLinks: [],
    remindersLastSweepAt: null as Date | null,
    updatedAt: new Date(0),
    updatedBy: null as string | null,
  };
}

describe("onboarding settings gating (admin API)", () => {
  async function adminSession() {
    const box = mailbox();
    const made = makeApp(box.fetchImpl);
    const { app, db, access } = made;
    await app.request(
      "/api/auth/sign-up/email",
      json({
        email: "admin@lifesmartfinance.com",
        password: "correct horse battery",
        name: "Admin",
      }),
      open,
    );
    for (const u of db.user as { email: string; role?: string; id: string }[]) {
      if (u.email === "admin@lifesmartfinance.com") {
        u.role = "admin";
        access.userMeta.set(u.id, { email: u.email });
        await access.setUserRoleIds(u.id, ["admin"]);
      }
    }
    const signIn = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "admin@lifesmartfinance.com", password: "correct horse battery" }),
      open,
    );
    return { ...made, box, cookie: cookieFrom(signIn) };
  }

  it("forbids onboarding settings without the manage permission", async () => {
    const box = mailbox();
    const { app, db } = makeApp(box.fetchImpl);
    await app.request(
      "/api/auth/sign-up/email",
      json({
        email: "staffer@lifesmartfinance.com",
        password: "correct horse battery",
        name: "Staff",
      }),
      open,
    );
    // Leave as non-admin user.
    void db;
    const signIn = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "staffer@lifesmartfinance.com", password: "correct horse battery" }),
      open,
    );
    const cookie = cookieFrom(signIn);
    const res = await app.request("/api/admin/onboarding", { headers: { cookie } }, open);
    expect(res.status).toBe(403);
  });

  it("lets an admin read and update toggles, and send a test welcome only to themselves", async () => {
    const { app, access, box, cookie } = await adminSession();
    const get = await app.request("/api/admin/onboarding", { headers: { cookie } }, open);
    expect(get.status).toBe(200);
    const before = (await get.json()) as { settings: { welcomeEmail: boolean } };
    expect(before.settings.welcomeEmail).toBe(true);

    const save = await app.request(
      "/api/admin/onboarding",
      {
        method: "POST",
        headers: { "content-type": "application/json", origin: ACCOUNTS, cookie },
        body: JSON.stringify({
          welcomeEmail: true,
          checklist: false,
          appsDirectory: true,
          adminNotification: false,
          inviteReminders: false,
          inviteExpiry: true,
          inviteExpiryDays: 10,
          resourceLinks: [{ label: "Handbook", url: "https://lifesmartfinance.com" }],
        }),
      },
      open,
    );
    expect(save.status).toBe(200);
    const saved = (await save.json()) as {
      settings: { checklist: boolean; inviteExpiryDays: number };
    };
    expect(saved.settings.checklist).toBe(false);
    expect(saved.settings.inviteExpiryDays).toBe(10);
    expect((await access.getOnboardingSettings()).checklist).toBe(false);

    const prior = box.sent.length;
    const test = await app.request(
      "/api/admin/onboarding/test-welcome",
      {
        method: "POST",
        headers: { "content-type": "application/json", origin: ACCOUNTS, cookie },
        body: "{}",
      },
      open,
    );
    expect(test.status).toBe(200);
    expect(box.sent.length).toBe(prior + 1);
    expect(box.sent[box.sent.length - 1]?.to).toEqual(["admin@lifesmartfinance.com"]);
    expect(box.sent[box.sent.length - 1]?.subject).toContain("[Test]");
    expect(box.sent[box.sent.length - 1]?.html).toContain("Welcome");
  });
});

describe("welcome email on invited sign-up", () => {
  it("sends a welcome email to the invited user (not a real address in tests)", async () => {
    const box = mailbox();
    const { app, db, access } = makeApp(box.fetchImpl);
    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "boss@lifesmartfinance.com", password: "correct horse battery", name: "Boss" }),
      open,
    );
    for (const u of db.user as { email: string; role?: string; id: string }[]) {
      if (u.email === "boss@lifesmartfinance.com") {
        u.role = "admin";
        access.userMeta.set(u.id, { email: u.email });
        await access.setUserRoleIds(u.id, ["admin"]);
      }
    }
    const signIn = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "boss@lifesmartfinance.com", password: "correct horse battery" }),
      inviteEnv,
    );
    const cookie = cookieFrom(signIn);
    const inviteRes = await app.request(
      "/api/admin/invites",
      {
        method: "POST",
        headers: { "content-type": "application/json", origin: ACCOUNTS, cookie },
        body: JSON.stringify({
          email: "delivered@resend.dev",
          name: "New Hire",
          roleIds: ["staff"],
        }),
      },
      inviteEnv,
    );
    expect(inviteRes.status).toBe(201);
    const invite = access.invites[access.invites.length - 1];
    const tokenRow = invite as { tokenHash: string };
    // Recover raw token by creating a known token path: use the invite page flow via acceptInvites path.
    // Sign up with the invite header by minting a fresh invite with a known token through the store.
    const { hashInviteToken, newInviteToken } = await import("../src/access");
    const token = newInviteToken();
    await access.createInvite({
      email: "delivered@resend.dev",
      name: "New Hire",
      invitedBy: null,
      tokenHash: await hashInviteToken(token),
      expiresAt: new Date(Date.now() + 86400000),
      roleIds: ["staff"],
    });
    void tokenRow;
    const beforeWelcome = box.sent.length;
    const signup = await app.request(
      "/api/auth/sign-up/email",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: ACCOUNTS,
          "x-lifesmart-invite": token,
        },
        body: JSON.stringify({
          email: "delivered@resend.dev",
          password: "correct horse battery",
          name: "New Hire",
        }),
      },
      inviteEnv,
    );
    expect(signup.status).toBe(200);
    // Welcome + optional admin notification are fire-and-forget; wait briefly.
    await new Promise((r) => setTimeout(r, 50));
    const welcome = box.sent.find((m) => m.subject.startsWith("Welcome to LifeSmart"));
    expect(welcome).toBeDefined();
    expect(welcome?.to).toEqual(["delivered@resend.dev"]);
    expect(welcome?.html).toContain("Welcome aboard");
    expect(beforeWelcome).toBeGreaterThanOrEqual(1);
  });
});

describe("afterInvitedSignup helper", () => {
  it("respects the welcomeEmail toggle", async () => {
    const box = mailbox();
    const access = memoryAccessStore();
    await access.updateOnboardingSettings(
      { welcomeEmail: false, adminNotification: false },
      "test",
    );
    access.userMeta.set("u1", { email: "delivered@resend.dev" });
    await afterInvitedSignup(open, access, box.fetchImpl, {
      userId: "u1",
      email: "delivered@resend.dev",
      name: "Sam",
      acceptedInviteIds: ["inv1"],
    });
    expect(box.sent).toHaveLength(0);

    await access.updateOnboardingSettings({ welcomeEmail: true }, "test");
    await afterInvitedSignup(open, access, box.fetchImpl, {
      userId: "u1",
      email: "delivered@resend.dev",
      name: "Sam",
      acceptedInviteIds: ["inv1"],
    });
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0]?.to).toEqual(["delivered@resend.dev"]);
  });

  it("sends a test welcome only to the signed-in admin", async () => {
    const box = mailbox();
    const access = memoryAccessStore();
    access.userMeta.set("admin1", { email: "delivered@resend.dev" });
    await access.setUserRoleIds("admin1", ["admin"]);
    await sendTestWelcomeEmail(open, access, box.fetchImpl, {
      id: "admin1",
      email: "delivered@resend.dev",
      name: "Admin",
    });
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0]?.to).toEqual(["delivered@resend.dev"]);
    expect(box.sent[0]?.subject).toContain("[Test]");
  });
});
