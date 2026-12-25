import { describe, expect, it, vi } from "vitest";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";
import {
  PASSWORD,
  api,
  enrolPasskey,
  enrolTotp,
  env,
  makeAdmin,
  signIn,
  signUp,
  totpFromUri,
  virtualAuthenticator,
} from "./mfa-helpers";

const DAY = 24 * 60 * 60 * 1000;

type SessionBody = {
  authenticated: boolean;
  permissions?: string[];
  roles?: { id: string }[];
  mfa?: { required: boolean; state: string; daysLeft: number | null; deadline: string | null };
  auth?: { amr: string[]; acr: string; mfa: boolean };
};

async function session(made: ReturnType<typeof makeApp>, cookie: string) {
  const res = await api(made, "/api/session", cookie);
  return { status: res.status, body: (await res.json()) as SessionBody };
}

/** Signs in with email and password and passes the authenticator challenge. */
async function signInWithTotp(made: ReturnType<typeof makeApp>, email: string, code: string) {
  const first = await signIn(made, email);
  expect(first.status).toBe(200);
  expect(await first.json()).toMatchObject({ twoFactorRedirect: true });
  const challenge = cookieFrom(first);
  const second = await api(made, "/api/auth/two-factor/verify-totp", challenge, { code });
  return { first, second, cookie: cookieFrom(second) };
}

describe("authenticator app (TOTP) enrolment and sign-in", () => {
  it("enrols with a QR link and 10 backup codes, then asks for a code at sign-in", async () => {
    const made = makeApp();
    const { cookie, user } = await signUp(made);

    const enable = await api(made, "/api/auth/two-factor/enable", cookie, { password: PASSWORD });
    expect(enable.status).toBe(200);
    const { totpURI, backupCodes } = (await enable.json()) as {
      totpURI: string;
      backupCodes: string[];
    };
    expect(totpURI).toMatch(/^otpauth:\/\/totp\/LifeSmart:/);
    expect(new URL(totpURI).searchParams.get("issuer")).toBe("LifeSmart");
    expect(backupCodes).toHaveLength(10);
    // Not switched on until the first code proves the app works.
    expect((made.db.user as { twoFactorEnabled?: boolean }[])[0]?.twoFactorEnabled).toBeFalsy();

    const verify = await api(made, "/api/auth/two-factor/verify-totp", cookie, {
      code: await totpFromUri(totpURI),
    });
    expect(verify.status).toBe(200);
    expect(user.twoFactorEnabled).toBe(true);

    const first = await signIn(made, "ada@example.com");
    expect(await first.json()).toMatchObject({ twoFactorRedirect: true });
    // The password step alone must not leave a usable session behind.
    const half = await api(made, "/api/session", cookieFrom(first));
    expect(half.status).toBe(401);

    const second = await api(made, "/api/auth/two-factor/verify-totp", cookieFrom(first), {
      code: await totpFromUri(totpURI),
    });
    expect(second.status).toBe(200);
    const live = await session(made, cookieFrom(second));
    expect(live.status).toBe(200);
    expect(live.body.auth).toMatchObject({ mfa: true, amr: ["pwd", "otp", "mfa"] });
  });

  it("rejects a wrong code and creates no session", async () => {
    const made = makeApp();
    const { cookie } = await signUp(made);
    const { totpURI } = await enrolTotp(made, cookie);
    const good = await totpFromUri(totpURI);
    const bad = good === "000000" ? "111111" : "000000";
    const { second, cookie: after } = await signInWithTotp(made, "ada@example.com", bad);
    expect(second.status).toBe(401);
    expect((await api(made, "/api/session", after)).status).toBe(401);
  });

  it("does not offer a challenge without the password step (no cookie, no entry)", async () => {
    const made = makeApp();
    const { cookie } = await signUp(made);
    const { totpURI } = await enrolTotp(made, cookie);
    const res = await made.app.request(
      "/api/auth/two-factor/verify-totp",
      json({ code: await totpFromUri(totpURI) }),
      env,
    );
    expect(res.status).toBe(401);
    expect(
      res.headers.getSetCookie().some((c) => c.includes("session_token=") && !/Max-Age=0/i.test(c)),
    ).toBe(false);
  });

  it("remembers a trusted device only when asked to", async () => {
    const made = makeApp();
    const { cookie } = await signUp(made);
    const { totpURI } = await enrolTotp(made, cookie);
    const signInWith = async (cookies: string) => {
      const res = await made.app.request(
        "/api/auth/sign-in/email",
        {
          ...json({ email: "ada@example.com", password: PASSWORD }),
          headers: { "content-type": "application/json", origin: ACCOUNTS, cookie: cookies },
        },
        env,
      );
      return ((await res.json()) as { twoFactorRedirect?: boolean }).twoFactorRedirect === true;
    };
    const finish = async (trustDevice: boolean) => {
      const first = await signIn(made, "ada@example.com");
      return api(made, "/api/auth/two-factor/verify-totp", cookieFrom(first), {
        code: await totpFromUri(totpURI),
        trustDevice,
      });
    };
    const once = await finish(false);
    expect(once.headers.getSetCookie().some((c) => c.includes("trust_device"))).toBe(false);
    expect(await signInWith(cookieFrom(once))).toBe(true);
    const trusted = await finish(true);
    expect(trusted.status).toBe(200);
    expect(await signInWith(cookieFrom(trusted))).toBe(false);
  });

  it("locks the account after repeated wrong codes", async () => {
    const made = makeApp();
    const { cookie } = await signUp(made);
    const { totpURI } = await enrolTotp(made, cookie);
    const good = await totpFromUri(totpURI);
    const bad = good === "000000" ? "111111" : "000000";
    let last = 0;
    for (let i = 0; i < 12; i++) {
      const first = await signIn(made, "ada@example.com");
      const res = await api(made, "/api/auth/two-factor/verify-totp", cookieFrom(first), {
        code: bad,
      });
      last = res.status;
    }
    expect([401, 429]).toContain(last);
    // Even the right code is refused while locked.
    const first = await signIn(made, "ada@example.com");
    const res = await api(made, "/api/auth/two-factor/verify-totp", cookieFrom(first), {
      code: await totpFromUri(totpURI),
    });
    expect(res.status).toBe(429);
  });

  it("needs the password to start enrolment", async () => {
    const made = makeApp();
    const { cookie } = await signUp(made);
    const res = await api(made, "/api/auth/two-factor/enable", cookie, { password: "wrong wrong" });
    expect(res.status).toBeGreaterThanOrEqual(400);
    const anon = await made.app.request(
      "/api/auth/two-factor/enable",
      json({ password: PASSWORD }),
      env,
    );
    expect(anon.status).toBe(401);
  });
});

describe("backup codes", () => {
  it("work once, are audited, and can be regenerated", async () => {
    const made = makeApp();
    const { cookie, user } = await signUp(made);
    const { backupCodes } = await enrolTotp(made, cookie);

    const first = await signIn(made, "ada@example.com");
    const used = await api(made, "/api/auth/two-factor/verify-backup-code", cookieFrom(first), {
      code: backupCodes[0],
    });
    expect(used.status).toBe(200);
    const live = await session(made, cookieFrom(used));
    expect(live.body.auth?.mfa).toBe(true);

    // The same code cannot be used again.
    const second = await signIn(made, "ada@example.com");
    const reuse = await api(made, "/api/auth/two-factor/verify-backup-code", cookieFrom(second), {
      code: backupCodes[0],
    });
    expect(reuse.status).toBeGreaterThanOrEqual(400);

    // A different one still works.
    const third = await signIn(made, "ada@example.com");
    const other = await api(made, "/api/auth/two-factor/verify-backup-code", cookieFrom(third), {
      code: backupCodes[1],
    });
    expect(other.status).toBe(200);

    const audit = await made.access.listAudit(50);
    const used2 = audit.filter((a) => a.action === "mfa.backup_code.used");
    expect(used2).toHaveLength(2);
    expect(used2[0]).toMatchObject({ actorId: user.id, target: user.id });
    // Codes are never written to the audit log.
    expect(JSON.stringify(audit)).not.toContain(backupCodes[0]);

    // Regenerating needs the password, replaces the set and is audited.
    const regen = await api(made, "/api/auth/two-factor/generate-backup-codes", cookieFrom(other), {
      password: PASSWORD,
    });
    expect(regen.status).toBe(200);
    const fresh = ((await regen.json()) as { backupCodes: string[] }).backupCodes;
    expect(fresh).toHaveLength(10);
    const old = await signIn(made, "ada@example.com");
    const stale = await api(made, "/api/auth/two-factor/verify-backup-code", cookieFrom(old), {
      code: backupCodes[2],
    });
    expect(stale.status).toBeGreaterThanOrEqual(400);
    expect(
      (await made.access.listAudit(50)).some((a) => a.action === "mfa.backup_codes.regenerated"),
    ).toBe(true);
  });
});

describe("passkeys", () => {
  it("registers a passkey, lists it, renames it and signs in with it", async () => {
    const made = makeApp();
    const { cookie, user } = await signUp(made);
    const { authenticator, res } = await enrolPasskey(made, cookie);
    expect(res.status).toBe(200);
    expect(made.db.passkey).toHaveLength(1);

    const list = await api(made, "/api/auth/passkey/list-user-passkeys", cookie);
    const passkeys = (await list.json()) as { id: string; name: string }[];
    expect(passkeys).toHaveLength(1);
    expect(passkeys[0]?.name).toBe("Test phone");

    const rename = await api(made, "/api/auth/passkey/update-passkey", cookie, {
      id: passkeys[0]?.id,
      name: "Work iPhone",
    });
    expect(rename.status).toBe(200);
    expect((made.db.passkey as { name: string }[])[0]?.name).toBe("Work iPhone");

    // Passwordless sign-in: options, then a signed assertion.
    const opts = await made.app.request("/api/auth/passkey/generate-authenticate-options", {}, env);
    expect(opts.status).toBe(200);
    const options = (await opts.json()) as { challenge: string; rpId: string };
    expect(options.rpId).toBe("accounts.lifesmartfinance.com");
    const signed = await made.app.request(
      "/api/auth/passkey/verify-authentication",
      json({ response: authenticator.assert(options) }, ACCOUNTS, cookieFrom(opts)),
      env,
    );
    expect(signed.status).toBe(200);
    const live = await session(made, cookieFrom(signed));
    expect(live.status).toBe(200);
    expect(live.body.auth).toMatchObject({ mfa: true });
    expect(live.body.auth?.amr).toEqual(expect.arrayContaining(["hwk", "user", "mfa"]));

    const audit = (await made.access.listAudit(50)).map((a) => a.action);
    expect(audit).toEqual(expect.arrayContaining(["mfa.passkey.added", "mfa.passkey.renamed"]));
    expect(user.id).toBeTruthy();
  });

  it("refuses a tampered signature, the wrong origin and an unknown credential", async () => {
    const made = makeApp();
    const { cookie } = await signUp(made);
    const { authenticator } = await enrolPasskey(made, cookie);

    async function attempt(response: unknown) {
      const opts = await made.app.request(
        "/api/auth/passkey/generate-authenticate-options",
        {},
        env,
      );
      const options = (await opts.json()) as { challenge: string };
      const body =
        typeof response === "function" ? (response as (o: unknown) => unknown)(options) : response;
      const res = await made.app.request(
        "/api/auth/passkey/verify-authentication",
        json({ response: body }, ACCOUNTS, cookieFrom(opts)),
        env,
      );
      return res;
    }
    const tampered = await attempt((o: { challenge: string }) =>
      authenticator.assert(o, ACCOUNTS, true),
    );
    expect(tampered.status).toBeGreaterThanOrEqual(400);
    expect(
      tampered.headers
        .getSetCookie()
        .some((c) => c.includes("session_token=") && !/Max-Age=0/i.test(c)),
    ).toBe(false);

    const wrongOrigin = await attempt((o: { challenge: string }) =>
      authenticator.assert(o, "https://evil.example"),
    );
    expect(wrongOrigin.status).toBeGreaterThanOrEqual(400);

    const stranger = virtualAuthenticator();
    const unknown = await attempt((o: { challenge: string }) => stranger.assert(o));
    expect(unknown.status).toBeGreaterThanOrEqual(400);
    expect((await made.access.listAudit(50)).filter((a) => a.action === "login").length).toBe(0);
  });

  it("refuses a registration from a different origin", async () => {
    const made = makeApp();
    const { cookie } = await signUp(made);
    const authenticator = virtualAuthenticator();
    const optionsRes = await api(made, "/api/auth/passkey/generate-register-options", cookie);
    const options = (await optionsRes.json()) as { challenge: string };
    const res = await api(
      made,
      "/api/auth/passkey/verify-registration",
      [cookie, cookieFrom(optionsRes)].join("; "),
      { response: authenticator.register(options, "https://evil.example") },
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(made.db.passkey).toHaveLength(0);
  });

  it("requires a session to register or manage passkeys", async () => {
    const made = makeApp();
    const reg = await made.app.request("/api/auth/passkey/generate-register-options", {}, env);
    expect(reg.status).toBe(401);
    const list = await made.app.request("/api/auth/passkey/list-user-passkeys", {}, env);
    expect(list.status).toBe(401);
  });

  it("does not let one person rename or delete another person's passkey", async () => {
    const made = makeApp();
    const a = await signUp(made, "a@example.com");
    const b = await signUp(made, "b@example.com");
    const { res } = await enrolPasskey(made, a.cookie);
    const id = ((await res.json()) as { id: string }).id;
    const rename = await api(made, "/api/auth/passkey/update-passkey", b.cookie, {
      id,
      name: "mine",
    });
    expect(rename.status).toBeGreaterThanOrEqual(400);
    const del = await api(made, "/api/auth/passkey/delete-passkey", b.cookie, { id });
    expect(del.status).toBeGreaterThanOrEqual(400);
    expect(made.db.passkey).toHaveLength(1);
  });
});

describe("enforcement for admin roles", () => {
  /** A signed-up person made Admin, with a fresh session (the cookie cache holds the old role). */
  async function promote(made: ReturnType<typeof makeApp>, email: string) {
    const { user } = await signUp(made, email);
    await makeAdmin(made, user);
    const res = await signIn(made, email);
    expect(res.status).toBe(200);
    return { cookie: cookieFrom(res), user };
  }
  async function admin() {
    const made = makeApp();
    const { cookie, user } = await promote(made, "boss@example.com");
    return { made, cookie, user };
  }

  it("starts a 14 day grace with a banner, and keeps admin working", async () => {
    const { made, cookie, user } = await admin();
    const s = await session(made, cookie);
    expect(s.body.mfa).toMatchObject({ required: true, state: "grace", daysLeft: 14 });
    expect(s.body.mfa?.deadline).toBeTruthy();
    expect(made.mfa.graces.has(user.id)).toBe(true);
    expect((await api(made, "/api/admin/users", cookie)).status).toBe(200);

    const home = await made.app.request("/security", { headers: { cookie } }, env);
    const html = await home.text();
    expect(html).toContain("Two-step sign-in is required");
    expect(html).toContain("14 days");
  });

  it("does not require it of an ordinary user", async () => {
    const made = makeApp();
    const { cookie } = await signUp(made);
    const s = await session(made, cookie);
    expect(s.body.mfa).toMatchObject({ required: false, state: "not_required" });
    const html = await (await made.app.request("/security", { headers: { cookie } }, env)).text();
    expect(html).not.toContain("Two-step sign-in is required");
  });

  it("counts the grace days from the first time it sees the person, and never restarts it", async () => {
    const { made, cookie, user } = await admin();
    await session(made, cookie);
    const started = made.mfa.graces.get(user.id)!;
    made.mfa.graces.set(user.id, new Date(started.getTime() - 10 * DAY));
    const s = await session(made, cookie);
    expect(s.body.mfa?.state).toBe("grace");
    expect(s.body.mfa?.daysLeft).toBe(4);
    expect(made.mfa.graces.get(user.id)!.getTime()).toBe(started.getTime() - 10 * DAY);
  });

  it("blocks admin access after the grace period but still lets them open Security", async () => {
    const { made, cookie, user } = await admin();
    await session(made, cookie);
    made.mfa.graces.set(user.id, new Date(Date.now() - 15 * DAY));

    const s = await session(made, cookie);
    expect(s.status).toBe(200);
    expect(s.body.mfa?.state).toBe("blocked");
    expect(s.body.permissions).toEqual([]);
    expect(s.body.roles).toEqual([]);

    const users = await api(made, "/api/admin/users", cookie);
    expect(users.status).toBe(403);
    expect(await users.json()).toMatchObject({ error: "MFA_REQUIRED" });
    const keys = await api(made, "/api/admin/keys", cookie);
    expect(keys.status).toBe(403);
    const change = await api(made, "/api/admin/domains", cookie, { domain: "example.org" });
    expect(change.status).toBe(403);

    const adminPage = await made.app.request("/admin", { headers: { cookie } }, env);
    expect(adminPage.status).toBe(302);
    expect(adminPage.headers.get("location")).toBe("/security?mfa=required");

    const security = await made.app.request("/security", { headers: { cookie } }, env);
    expect(security.status).toBe(200);
    const html = await security.text();
    expect(html).toContain("blocked");
    // The admin link is gone from the account pages.
    expect(html).not.toContain('href="/admin"');
  });

  it("restores access the moment they enrol an authenticator app", async () => {
    const { made, cookie, user } = await admin();
    await session(made, cookie);
    made.mfa.graces.set(user.id, new Date(Date.now() - 15 * DAY));
    expect((await api(made, "/api/admin/users", cookie)).status).toBe(403);
    const enrolled = await enrolTotp(made, cookie);
    expect((await session(made, enrolled.cookie)).body.mfa?.state).toBe("compliant");
    expect((await api(made, "/api/admin/users", enrolled.cookie)).status).toBe(200);
  });

  it("restores access when they add a passkey instead", async () => {
    const { made, cookie, user } = await admin();
    await session(made, cookie);
    made.mfa.graces.set(user.id, new Date(Date.now() - 15 * DAY));
    const { res } = await enrolPasskey(made, cookie);
    expect(res.status).toBe(200);
    expect((await session(made, cookie)).body.mfa).toMatchObject({
      state: "compliant",
      required: true,
    });
    expect((await api(made, "/api/admin/users", cookie)).status).toBe(200);
  });

  it("signs out the person's other sessions when they enrol an authenticator app", async () => {
    const { made, cookie } = await admin();
    const other = cookieFrom(await signIn(made, "boss@example.com"));
    expect((await session(made, other)).status).toBe(200);
    const enrolled = await enrolTotp(made, cookie);
    expect((await session(made, enrolled.cookie)).status).toBe(200);
    expect((await session(made, cookie)).status).toBe(401);
    expect((await session(made, other)).status).toBe(401);
  });

  it("signs out the person's other sessions when they add a passkey", async () => {
    const { made, cookie } = await admin();
    const other = cookieFrom(await signIn(made, "boss@example.com"));
    expect((await session(made, other)).status).toBe(200);
    const { res } = await enrolPasskey(made, cookie);
    expect(res.status).toBe(200);
    expect((await session(made, cookie)).status).toBe(200);
    expect((await session(made, other)).status).toBe(401);
  });

  it("ticks the welcome checklist's security step by itself", async () => {
    const { made, cookie, user } = await admin();
    expect((await made.access.getOnboardingProgress(user.id)).securityDone).toBe(false);
    await enrolTotp(made, cookie);
    expect((await made.access.getOnboardingProgress(user.id)).securityDone).toBe(true);
  });

  it("stops a required person removing their last factor, but not an ordinary user", async () => {
    const { made, cookie } = await admin();
    const { cookie: c2 } = await enrolTotp(made, cookie);
    const refused = await api(made, "/api/auth/two-factor/disable", c2, { password: PASSWORD });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ code: "MFA_REQUIRED_FOR_ROLE" });

    // With a passkey as well, removing the authenticator app is fine...
    const { res } = await enrolPasskey(made, c2);
    expect(res.status).toBe(200);
    const allowed = await api(made, "/api/auth/two-factor/disable", c2, { password: PASSWORD });
    expect(allowed.status).toBe(200);
    const c3 = cookieFrom(allowed) || c2;
    // ...but the last passkey cannot then be deleted.
    const id = (made.db.passkey as { id: string }[])[0]?.id;
    const last = await api(made, "/api/auth/passkey/delete-passkey", c3, { id });
    expect(last.status).toBe(400);
    expect(await last.json()).toMatchObject({ code: "MFA_REQUIRED_FOR_ROLE" });
    expect(made.db.passkey).toHaveLength(1);

    const plain = makeApp();
    const p = await signUp(plain, "pupil@example.com");
    const t = await enrolTotp(plain, p.cookie);
    expect(
      (await api(plain, "/api/auth/two-factor/disable", t.cookie, { password: PASSWORD })).status,
    ).toBe(200);
  });

  it("owners see compliance in admin", async () => {
    const { made, cookie, user } = await admin();
    const other = await promote(made, "second@example.com");
    other.cookie = (await enrolTotp(made, other.cookie)).cookie;
    await session(made, cookie);
    made.mfa.graces.set(user.id, new Date(Date.now() - 20 * DAY));
    // The blocked person cannot read it; the compliant one can.
    expect((await api(made, "/api/admin/mfa", cookie)).status).toBe(403);
    const res = await api(made, "/api/admin/mfa", other.cookie);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      summary: Record<string, number>;
      people: { email: string; state: string }[];
    };
    expect(body.summary).toMatchObject({ required: 2, compliant: 1, blocked: 1, grace: 0 });
    expect(body.people.map((p) => [p.email, p.state]).sort()).toEqual([
      ["boss@example.com", "blocked"],
      ["second@example.com", "compliant"],
    ]);
  });
});

describe("support-assisted reset", () => {
  async function setup() {
    const sent: { to: string; subject: string; text: string }[] = [];
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as {
        to: string[];
        subject: string;
        text: string;
      };
      sent.push({ to: payload.to[0] ?? "", subject: payload.subject, text: payload.text });
      return Response.json({ id: "email_1" });
    });
    const made = makeApp(fetchImpl as unknown as typeof fetch);
    const mailEnv = makeEnv({ RESEND_API_KEY: "re_test" });
    const run = (path: string, cookie: string, body?: unknown) =>
      made.app.request(
        path,
        body === undefined ? { headers: { cookie } } : json(body, ACCOUNTS, cookie),
        mailEnv,
      );
    const promote = async (email: string) => {
      const { user } = await signUp(made, email);
      await makeAdmin(made, user);
      return { user, cookie: cookieFrom(await signIn(made, email)) };
    };
    const support = await promote("support@example.com");
    const target = await promote("target@example.com");
    const enrolled = await enrolTotp(made, target.cookie);
    await enrolPasskey(made, enrolled.cookie);
    const supportEnrolled = await enrolTotp(made, support.cookie);
    return { made, run, sent, support: { ...support, cookie: supportEnrolled.cookie }, target };
  }

  it("removes every factor, signs the person out everywhere, audits it and emails them", async () => {
    const { made, run, sent, support, target } = await setup();
    const res = await run(`/api/admin/users/${target.user.id}/mfa-reset`, support.cookie, {
      reason: "Lost phone, ticket SUP-123",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, removed: { totp: true, passkeys: 1 } });

    expect(made.db.twoFactor).toHaveLength(1); // support's own, not the target's
    expect(made.db.passkey).toHaveLength(0);
    expect(target.user.twoFactorEnabled).toBe(false);
    expect((made.db.session as { userId: string }[]).some((s) => s.userId === target.user.id)).toBe(
      false,
    );
    // They are signed out and can sign in with just the password again.
    const again = await signIn(made, "target@example.com");
    expect(await again.json()).not.toHaveProperty("twoFactorRedirect");

    const audit = (await made.access.listAudit(50)).find((a) => a.action === "mfa.reset")!;
    expect(audit).toMatchObject({
      actorEmail: "support@example.com",
      target: "target@example.com",
      detail: { reason: "Lost phone, ticket SUP-123", hadTotp: true, passkeysRemoved: 1 },
    });
    const mail = sent.find((m) => m.subject.includes("two-step sign-in was reset"));
    expect(mail?.to).toBe("target@example.com");
    // The email never carries the support reason or any secret.
    expect(mail?.text).not.toContain("SUP-123");
  });

  it("needs a reason, refuses self-reset, and is not for people without the permission", async () => {
    const { made, run, support, target } = await setup();
    const noReason = await run(`/api/admin/users/${target.user.id}/mfa-reset`, support.cookie, {});
    expect(noReason.status).toBe(400);
    expect(await noReason.json()).toMatchObject({ error: "REASON_REQUIRED" });
    const self = await run(`/api/admin/users/${support.user.id}/mfa-reset`, support.cookie, {
      reason: "myself please",
    });
    expect(self.status).toBe(400);
    expect(await self.json()).toMatchObject({ error: "SELF" });
    expect(made.db.passkey).toHaveLength(1);

    const pupil = await signUp(made, "pupil@example.com");
    const denied = await run(`/api/admin/users/${target.user.id}/mfa-reset`, pupil.cookie, {
      reason: "because I said so",
    });
    expect(denied.status).toBe(403);
    expect(made.db.passkey).toHaveLength(1);
    const anon = await made.app.request(
      `/api/admin/users/${target.user.id}/mfa-reset`,
      json({ reason: "anonymous reset" }),
      env,
    );
    expect(anon.status).toBe(401);
  });

  it("refuses a cross-site request and an unknown person", async () => {
    const { run, support, made } = await setup();
    const forged = await made.app.request(
      "/api/admin/users/anyone/mfa-reset",
      json({ reason: "forged request" }, "https://evil.example", support.cookie),
      env,
    );
    expect(forged.status).toBe(403);
    const missing = await run("/api/admin/users/does-not-exist/mfa-reset", support.cookie, {
      reason: "no such person",
    });
    expect(missing.status).toBe(404);
  });
});

describe("authenticator QR code", () => {
  it("renders the setup link as an SVG for a signed-in person only", async () => {
    const made = makeApp();
    const { cookie } = await signUp(made);
    const uri =
      "otpauth://totp/LifeSmart:ada%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=LifeSmart";
    const ok = await api(made, "/api/security/totp-qr", cookie, { uri });
    expect(ok.status).toBe(200);
    const { svg } = (await ok.json()) as { svg: string };
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).not.toContain("<script");

    expect(
      (await api(made, "/api/security/totp-qr", cookie, { uri: "https://evil.example" })).status,
    ).toBe(400);
    expect(
      (await api(made, "/api/security/totp-qr", cookie, { uri: "javascript:alert(1)" })).status,
    ).toBe(400);
    expect((await made.app.request("/api/security/totp-qr", json({ uri }), env)).status).toBe(401);
    expect(
      (
        await made.app.request(
          "/api/security/totp-qr",
          json({ uri }, "https://evil.example", cookie),
          env,
        )
      ).status,
    ).toBe(403);
  });
});

describe("existing sign-in is unchanged for people without a second step", () => {
  it("password sign-in still returns a session straight away", async () => {
    const made = makeApp();
    await signUp(made);
    const res = await signIn(made, "ada@example.com");
    expect(res.status).toBe(200);
    expect(await res.json()).not.toHaveProperty("twoFactorRedirect");
    const live = await session(made, cookieFrom(res));
    expect(live.status).toBe(200);
    expect(live.body.auth).toMatchObject({ mfa: false, amr: ["pwd"] });
  });
});
