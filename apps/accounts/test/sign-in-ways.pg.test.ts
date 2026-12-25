import { describe, expect, it, vi } from "vitest";
import { ACCOUNTS, cookieFrom, json, makeEnv } from "./helpers";
import { totpFromUri } from "./mfa-helpers";
import { usePgApp } from "./pg";

const t = usePgApp({ MICROSOFT_CLIENT_ID: "ms-id", MICROSOFT_CLIENT_SECRET: "ms-secret" });
const PASSWORD = "correct horse battery staple";
const body = async (res: Response) => (await res.json()) as Record<string, unknown>;
const confirmed = async (email: string) => {
  const person = await t.person(email);
  await t.sql.query(`UPDATE "user" SET email_verified = true WHERE id = $1`, [person.id]);
  t.mails.length = 0;
  return person;
};
const send = (email: string, type = "sign-in") =>
  t.request("/api/auth/email-otp/send-verification-otp", json({ email, type }));
/** Email goes out after the answer, so that the time taken says nothing. */
const mailed = (count: number) => vi.waitFor(() => expect(t.mails).toHaveLength(count));
const enter = (email: string, otp: string) =>
  t.request("/api/auth/sign-in/email-otp", json({ email, otp }));
async function code() {
  await vi.waitFor(() => expect(t.mails.at(-1)?.subject).toMatch(/\b\d{6}\b/));
  return /\b\d{6}\b/.exec(t.mails.at(-1)!.subject)![0];
}
const session = async (cookie: string) =>
  body(await t.request("/api/session", { headers: { cookie } }));

async function school(security: object = {}) {
  const org = await t
    .access()
    .orgs.create({ name: "Oakfield Academy", kind: "school", country: "GB" });
  await t.sql.query(`UPDATE organisation SET security = $2::jsonb WHERE id = $1`, [
    org.id,
    JSON.stringify(security),
  ]);
  await t.sql.query(
    `INSERT INTO organisation_domain (organisation_id, domain, verified_at) VALUES ($1, 'oakfield.example', now())`,
    [org.id],
  );
  return org;
}

describe("a code by email", () => {
  it("signs someone in once, and is not kept in the clear", async () => {
    const ada = await confirmed("ada@x.example");
    expect((await send(ada.email)).status).toBe(200);
    const otp = await code();
    expect(JSON.stringify(await t.sql.query(`SELECT * FROM verification`))).not.toContain(otp);
    const res = await enter(ada.email, otp);
    expect(res.status).toBe(200);
    expect(await session(cookieFrom(res))).toMatchObject({ user: { email: ada.email } });
    expect((await enter(ada.email, otp)).status).toBe(400);
    const [row] = await t.sql.query(`SELECT method, ok FROM sign_in_attempt WHERE ok`);
    expect(row).toEqual({ method: "email code", ok: true });
    // The password still works.
    const again = await t.request(
      "/api/auth/sign-in/email",
      json({ email: ada.email, password: PASSWORD }),
    );
    expect(again.status).toBe(200);
  });

  it("answers the same for an address with no account, and emails nobody", async () => {
    await confirmed("ada@x.example");
    const known = await send("ada@x.example");
    await mailed(1);
    const unknown = await send("nobody@x.example");
    expect([unknown.status, await unknown.text()]).toEqual([known.status, await known.text()]);
    await new Promise((done) => setTimeout(done, 100));
    expect(t.mails).toHaveLength(1);
  });

  it("stops after a few wrong codes, and after too many requests", async () => {
    const ada = await confirmed("ada@x.example");
    await send(ada.email);
    const right = await code();
    const wrong = right === "000000" ? "111111" : "000000";
    for (let i = 0; i < 3; i++) expect((await enter(ada.email, wrong)).status).toBe(400);
    expect((await enter(ada.email, right)).ok).toBe(false);
    for (let i = 0; i < 5; i++) expect((await send(ada.email)).status).toBe(200);
    expect((await send(ada.email)).status).toBe(429);
  });

  it("still asks for the second step", async () => {
    const ada = await confirmed("ada@x.example");
    const enable = await body(
      await ada.post("/api/auth/two-factor/enable", { password: PASSWORD }),
    );
    const uri = String(enable.totpURI);
    await ada.post("/api/auth/two-factor/verify-totp", { code: await totpFromUri(uri) });
    t.mails.length = 0;
    await send(ada.email);
    const res = await enter(ada.email, await code());
    expect(await body(res.clone())).toMatchObject({ twoFactorRedirect: true });
    const cookie = cookieFrom(res);
    expect((await session(cookie)).user ?? null).toBeNull();
    const second = await t.request(
      "/api/auth/two-factor/verify-totp",
      json({ code: await totpFromUri(uri) }, ACCOUNTS, cookie),
    );
    expect(second.status).toBe(200);
    expect(await session(cookieFrom(second))).toMatchObject({ user: { email: ada.email } });
  });

  it("sends the usual link to an unconfirmed address, so its password is kept", async () => {
    const ada = await t.person("ada@x.example");
    t.mails.length = 0;
    await send(ada.email);
    await mailed(1);
    expect(t.mails[0]!.text).toContain("/verify-email");
    const [row] = await t.sql.query(`SELECT count(*)::int AS n FROM account WHERE user_id = $1`, [
      ada.id,
    ]);
    expect(row!.n).toBe(1);
  });

  it("opens none of the plugin's other doors", async () => {
    await confirmed("ada@x.example");
    expect((await send("ada@x.example", "forget-password")).status).toBe(400);
    for (const path of [
      "reset-password",
      "verify-email",
      "change-email",
      "check-verification-otp",
    ]) {
      const res = await t.request(`/api/auth/email-otp/${path}`, json({ email: "ada@x.example" }));
      expect(res.status, path).toBe(404);
    }
    expect(t.mails).toHaveLength(0);
  });
});

describe("what an organisation allows", () => {
  it("covers codes, and older rules without passwords do not start allowing them", async () => {
    for (const rules of [{ code: false }, { password: false }]) {
      await t.sql.query(`DELETE FROM organisation WHERE name = 'Oakfield Academy'`);
      await t.sql.query(`DELETE FROM "user"`);
      const org = await school(rules);
      const ada = await confirmed("ada@oakfield.example");
      await t.access().orgs.setPrincipal(ada.id, "external");
      await t.access().orgs.addMember(org.id, ada.id, "member", ada.id);
      await send(ada.email);
      const res = await enter(ada.email, await code());
      expect(res.status).toBe(403);
      expect((await body(res)).message).toContain("does not allow emailed codes");
    }
  });

  it("tells the sign-in page by domain, whether or not the person exists", async () => {
    const ways = async (email: string) =>
      body(await t.request("/api/sign-in/ways", json({ email })));
    await school({ password: false, google: false, microsoft: true });
    const everything = { password: true, google: true, microsoft: true, code: true };
    expect(await ways("a@elsewhere.example")).toEqual({ ...everything, organisation: null });
    expect(await ways("nobody@oakfield.example")).toEqual({
      password: false,
      google: false,
      microsoft: true,
      code: false,
      organisation: null,
    });
  });
});

describe("Microsoft", () => {
  const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  /** Goes to Microsoft and back, as a browser would. */
  async function signIn(claims: object) {
    const start = await t.request(
      "/api/auth/sign-in/social",
      json({ provider: "microsoft", callbackURL: "/", errorCallbackURL: `${ACCOUNTS}/error` }),
    );
    const url = new URL(String((await body(start)).url));
    t.onFetch((to) => {
      if (!to.startsWith("https://login.microsoftonline.com/")) return null;
      const now = Math.floor(Date.now() / 1000);
      const token = `${b64({ alg: "RS256" })}.${b64({ aud: "ms-id", tid: "t1", iat: now, exp: now + 600, name: "Priya Shah", ...claims })}.sig`;
      return Response.json({ access_token: "a", token_type: "Bearer", id_token: token });
    });
    const original = globalThis.fetch;
    globalThis.fetch = t.fetch;
    try {
      const back = await t.request(
        `/api/auth/callback/microsoft?code=c&state=${url.searchParams.get("state")}`,
        { headers: { cookie: cookieFrom(start) } },
      );
      return { url, back, cookie: cookieFrom(back), to: back.headers.get("location") ?? "" };
    } finally {
      globalThis.fetch = original;
    }
  }

  it("is hidden until both secrets are set", async () => {
    const page = async (env = t.env) => (await t.request("/sign-in", {}, env)).text();
    expect(await page()).toContain('data-social="microsoft"');
    expect(await page(makeEnv({ MICROSOFT_CLIENT_ID: "ms-id" }))).not.toContain("Microsoft");
  });

  it("asks only for who they are", async () => {
    await confirmed("priya@x.example");
    const { url } = await signIn({ oid: "o1", email: "priya@x.example", xms_edov: true });
    expect(url.searchParams.get("scope")!.split(" ").sort()).toEqual([
      "email",
      "openid",
      "profile",
    ]);
  });

  it("joins an existing account when Microsoft vouches for the address", async () => {
    const org = await school();
    const priya = await confirmed("priya@oakfield.example");
    await t.access().orgs.setPrincipal(priya.id, "external");
    await t.access().orgs.addMember(org.id, priya.id, "member", priya.id);
    const { cookie } = await signIn({ oid: "o1", email: priya.email, xms_edov: true });
    expect(await session(cookie)).toMatchObject({ user: { id: priya.id } });
  });

  it("does not hand over an account to someone who only typed its address", async () => {
    const olive = await confirmed("olive@staff.example");
    const { cookie, to } = await signIn({ oid: "attacker", email: olive.email });
    expect(to).toContain("/error?error=account_not_linked");
    expect((await session(cookie)).user ?? null).toBeNull();
    const rows = await t.sql.query(`SELECT 1 FROM account WHERE provider_id = 'microsoft'`);
    expect(rows).toHaveLength(0);
  });

  it("does not hand over an invitation either", async () => {
    const olive = await t.person("olive@staff.example", { roles: ["owner"] });
    await olive.post("/api/admin/invites", { email: "vip@x.example", accessLevel: "admin" });
    const invited = async () =>
      (await t.sql.query(`SELECT accepted_at FROM invite WHERE email = 'vip@x.example'`))[0]!;
    await signIn({ oid: "attacker", email: "vip@x.example" });
    expect((await invited()).accepted_at).toBeNull();
  });
});

describe("an invitation", () => {
  it("waits for a confirmed address when someone signs up without its link", async () => {
    const olive = await t.person("olive@staff.example", { roles: ["owner"] });
    await olive.post("/api/admin/invites", { email: "vip@x.example", accessLevel: "admin" });
    t.mails.length = 0;
    const vip = await t.person("vip@x.example");
    const levels = () => t.sql.query(`SELECT role_id FROM user_role WHERE user_id = $1`, [vip.id]);
    expect(await levels()).toEqual([]);
    const link = /https:\S+verify-email\S+/.exec(t.mails.at(-1)!.text)![0];
    const url = new URL(link);
    await t.request(url.pathname + url.search);
    expect(await levels()).toEqual([{ role_id: "admin" }]);
  });
});
