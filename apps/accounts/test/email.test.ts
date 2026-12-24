import { describe, expect, it } from "vitest";
import { ACCOUNTS, json, makeApp, makeEnv } from "./helpers";

const env = makeEnv({
  RESEND_API_KEY: "re_test",
  EMAIL_FROM: "LifeSmart <accounts@lifesmartfinance.com>",
});

function mailbox() {
  const sent: { to: string[]; subject: string; text: string; from: string }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://api.resend.com/emails") {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: "re_" + String(sent.length) }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const linkIn = (i: number) => /https?:\/\/\S+/.exec(sent[i]?.text ?? "")?.[0] ?? "";
  return { sent, fetchImpl, linkIn };
}

describe("email verification and password reset (RESEND_API_KEY)", () => {
  it("sends a confirmation email on sign-up and marks the email verified from the link", async () => {
    const box = mailbox();
    const { app, db, access } = makeApp(box.fetchImpl);
    const res = await app.request(
      "/api/auth/sign-up/email",
      json({ email: "new@example.com", password: "correct horse", name: "New" }),
      env,
    );
    expect(res.status).toBe(200);
    expect(box.sent).toHaveLength(1);
    expect(access.emails).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          toEmail: "new@example.com",
          template: "verification",
          status: "sent",
          resendId: "re_1",
        }),
      ]),
    );
    expect(box.sent[0]).toMatchObject({
      to: ["new@example.com"],
      subject: "Confirm your LifeSmart email",
    });
    expect(box.sent[0]?.from).toContain("lifesmartfinance.com");
    const link = new URL(box.linkIn(0));
    expect(link.origin).toBe(ACCOUNTS);
    const verify = await app.request(link.pathname + link.search, {}, env);
    expect([200, 302]).toContain(verify.status);
    // (Read the store: the 5-minute session cookie cache would still show the old value.)
    const stored = (db.user as { email: string; emailVerified: boolean }[]).find(
      (u) => u.email === "new@example.com",
    );
    expect(stored?.emailVerified).toBe(true);
  });

  it("resets a password through the emailed link", async () => {
    const box = mailbox();
    const { app } = makeApp(box.fetchImpl);
    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "forgot@example.com", password: "correct horse", name: "F" }),
      env,
    );
    const req = await app.request(
      "/api/auth/request-password-reset",
      json({ email: "forgot@example.com", redirectTo: `${ACCOUNTS}/reset-password` }),
      env,
    );
    expect(req.status).toBe(200);
    const mail = box.sent.find((m) => m.subject === "Reset your LifeSmart password");
    expect(mail).toBeDefined();
    const link = new URL(/https?:\/\/\S+/.exec(mail?.text ?? "")?.[0] ?? "");
    const cb = await app.request(link.pathname + link.search, {}, env);
    expect(cb.status).toBe(302);
    const landing = new URL(cb.headers.get("location") ?? "", ACCOUNTS);
    expect(landing.pathname).toBe("/reset-password");
    const token = landing.searchParams.get("token") ?? "";
    const page = await app.request(`/reset-password?token=${token}`, {}, env);
    expect(await page.text()).toContain(`data-token="${token}"`);
    const reset = await app.request(
      "/api/auth/reset-password",
      json({ newPassword: "new battery staple", token }),
      env,
    );
    expect(reset.status).toBe(200);
    const oldPw = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "forgot@example.com", password: "correct horse" }),
      env,
    );
    expect(oldPw.status).toBe(401);
    const newPw = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "forgot@example.com", password: "new battery staple" }),
      env,
    );
    expect(newPw.status).toBe(200);
  });

  it("does not reveal whether an email has an account", async () => {
    const box = mailbox();
    const { app } = makeApp(box.fetchImpl);
    const res = await app.request(
      "/api/auth/request-password-reset",
      json({ email: "nobody@example.com", redirectTo: `${ACCOUNTS}/reset-password` }),
      env,
    );
    expect(res.status).toBe(200);
    expect(box.sent).toHaveLength(0);
  });

  it("is off without RESEND_API_KEY: no emails, no reset pages, sign-up unchanged", async () => {
    const box = mailbox();
    const { app } = makeApp(box.fetchImpl);
    const plain = makeEnv();
    const res = await app.request(
      "/api/auth/sign-up/email",
      json({ email: "plain@example.com", password: "correct horse", name: "P" }),
      plain,
    );
    expect(res.status).toBe(200);
    expect(box.sent).toHaveLength(0);
    expect((await app.request("/forgot-password", {}, plain)).status).toBe(302);
    expect(await (await app.request("/sign-in", {}, plain)).text()).not.toContain(
      "Forgot your password",
    );
    expect(await (await app.request("/sign-in", {}, env)).text()).toContain("Forgot your password");
  });
});
