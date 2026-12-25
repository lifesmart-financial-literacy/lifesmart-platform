import { describe, expect, it } from "vitest";
import { sendAndLogMail } from "../src/email";
import { finishDeletions } from "../src/governance/deletion";
import { maybeSendInviteReminders } from "../src/onboarding-flow";
import { sendWeeklySummaries } from "../src/orgs/weekly";
import { ACCOUNTS, json } from "./helpers";
import { usePgApp } from "./pg";

const t = usePgApp();
const run = (text: string, params: unknown[] = []) => t.sql.query(text, params);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response) => (await res.json()) as any;
const ctx = () => ({
  env: t.env,
  sql: t.sql,
  access: t.access(),
  fetch: t.fetch,
  auth: t.auth(),
});
/** The address of a link in the newest email to somebody. */
const link = (path: string) => {
  const mail = [...t.mails].reverse().find((m) => m.text.includes(path))!;
  return new URL(new RegExp(`https://\\S+${path}\\S*`).exec(mail.text)![0]);
};
const signIn = async (email: string, password: string) => {
  const res = await t.request("/api/auth/sign-in/email", json({ email, password }));
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
};

describe("deleting your own account", () => {
  const ask = async () => {
    const ada = await t.person("ada@x.example");
    t.mails.length = 0;
    expect((await ada.post("/api/me/delete", { confirm: "DELETE" })).status).toBe(200);
    return ada;
  };

  it("signs them out, waits a week, and can be undone from the email", async () => {
    const ada = await ask();
    const res = await ada.get("/");
    expect(res.headers.get("location")).toContain("/sign-in");
    expect(await finishDeletions(ctx())).toEqual({ deleted: 0, held: 0 });
    const undo = link("/privacy/keep");
    const page = await t.request(undo.pathname + undo.search);
    expect(await page.text()).toContain("Keep your account?");
    // Opening the page changes nothing.
    expect(await run(`SELECT 1 FROM account_deletion`)).toHaveLength(1);
    const token = undo.searchParams.get("token");
    expect((await t.request("/api/account/keep", json({ token }))).status).toBe(200);
    expect((await t.request("/api/account/keep", json({ token }))).status).toBe(400);
    await run(`UPDATE account_deletion SET delete_after = now()`);
    expect(await finishDeletions(ctx())).toEqual({ deleted: 0, held: 0 });
    expect(await signIn(ada.email, ada.password)).toContain("session");
    const log = await run(
      `SELECT action FROM audit_log WHERE action LIKE 'account.delete%' ORDER BY created_at`,
    );
    expect(log.map((r) => r.action)).toEqual(["account.delete_asked", "account.delete_stopped"]);
  });

  it("can be undone by signing in, and says so on every page", async () => {
    const ada = await ask();
    const cookie = await signIn(ada.email, ada.password);
    const page = async () => (await t.request("/profile", { headers: { cookie } })).text();
    expect(await page()).toContain("Your account will be deleted on");
    expect((await t.request("/api/me/keep", json({}, ACCOUNTS, cookie))).status).toBe(200);
    expect(await page()).not.toContain("Your account will be deleted on");
  });

  it("goes after a week, and the link no longer helps", async () => {
    const ada = await ask();
    const token = link("/privacy/keep").searchParams.get("token");
    await run(`UPDATE account_deletion SET delete_after = now() - interval '1 second'`);
    expect((await t.request("/api/account/keep", json({ token }))).status).toBe(400);
    expect(await finishDeletions(ctx())).toEqual({ deleted: 1, held: 0 });
    expect(await run(`SELECT 1 FROM "user" WHERE id = $1`, [ada.id])).toHaveLength(0);
  });

  it("needs a recent proof of who they are, the word typed, and has no other way in", async () => {
    const ada = await t.person("ada@x.example");
    expect((await ada.post("/api/me/delete", { confirm: "delete" })).status).toBe(400);
    expect((await ada.post("/api/auth/delete-user", { password: ada.password })).status).toBe(404);
    await run(`UPDATE session SET created_at = now() - interval '2 hours'`);
    const res = await ada.post("/api/me/delete", { confirm: "DELETE" });
    expect([res.status, (await read(res)).error]).toEqual([403, "STEP_UP_REQUIRED"]);
    expect(await run(`SELECT 1 FROM account_deletion`)).toHaveLength(0);
  });

  it("is listed for staff, who can stop it", async () => {
    const owner = await t.person("olive@staff.example", { roles: ["owner"] });
    const ada = await ask();
    const list = async () => read(await owner.get("/api/admin/data-requests"));
    expect((await list()).waiting).toMatchObject([{ id: ada.id, email: ada.email, held: null }]);
    expect(await (await owner.get("/admin/data-requests")).text()).toContain(ada.email);
    expect((await owner.post(`/api/admin/data-requests/${ada.id}/keep`)).status).toBe(200);
    const after = await list();
    expect(after.waiting).toEqual([]);
    expect(after.done[0]).toMatchObject({ action: "account.delete_stopped", by: owner.email });
    const sam = await t.person("sam@x.example");
    expect((await sam.get("/api/admin/data-requests")).status).toBe(403);
  });
});

describe("a copy of your data", () => {
  it("can be read, or given to another service", async () => {
    const ada = await t.person("ada@x.example", { name: "Ada <script>" });
    const page = await read(await ada.post("/api/me/export", { format: "page" }));
    expect(page).toMatchObject({ filename: "lifesmart-account.html", type: "text/html" });
    expect(page.file).toContain("ada@x.example");
    expect(page.file).not.toContain("<script");
    expect((await read(await ada.post("/api/me/export"))).file.account.email).toBe(ada.email);
  });

  it("comes by a link that ends, and only works for them", async () => {
    const ada = await t.person("ada@x.example");
    const sam = await t.person("sam@x.example");
    await run(`UPDATE session SET created_at = now() - interval '2 hours'`);
    expect((await ada.post("/api/me/export")).status).toBe(403);
    expect((await ada.post("/api/me/export/email")).status).toBe(200);
    const url = link("/privacy/copy");
    const token = url.searchParams.get("token");
    const path = url.pathname + url.search;
    expect((await ada.get(path)).status).toBe(200);
    expect((await sam.get(path)).status).toBe(410);
    expect((await t.request(path)).headers.get("location")).toContain("/sign-in");
    expect((await sam.post("/api/me/export", { token })).status).toBe(403);
    expect((await ada.post("/api/me/export", { token })).status).toBe(200);
    await run(`UPDATE data_copy_link SET expires_at = now()`);
    expect((await ada.post("/api/me/export", { token })).status).toBe(403);
  });
});

describe("which emails somebody gets", () => {
  const mail = (to: string, template: "product_update" | "security_alert" | "password_reset") =>
    sendAndLogMail(
      t.env,
      {
        to,
        subject: "Hello",
        heading: "Hello",
        body: "Hello",
        action: { label: "Open", url: ACCOUNTS },
        template,
      },
      t.fetch,
      t.access(),
    );

  it("stops product updates when they are off, and never security", async () => {
    const ada = await t.person("ada@x.example");
    t.mails.length = 0;
    await mail(ada.email, "product_update");
    expect(t.mails).toHaveLength(1);
    const off = json({ notifyEmailProduct: false }, ACCOUNTS, ada.cookie);
    expect((await t.request("/api/profile/me", { ...off, method: "PATCH" })).status).toBe(200);
    await mail("ADA@x.example", "product_update");
    expect(t.mails).toHaveLength(1);
    await mail(ada.email, "security_alert");
    await mail(ada.email, "password_reset");
    expect(t.mails).toHaveLength(3);
    expect(t.mails[2]!.text).not.toContain("/emails?");
  });

  it("can be changed from the email without signing in", async () => {
    const ada = await t.person("ada@x.example");
    t.mails.length = 0;
    await mail(ada.email, "product_update");
    const sent = t.mails[0] as unknown as { headers: Record<string, string>; text: string };
    expect(sent.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const url = link("/emails");
    expect(url.href).not.toContain("ada");
    const page = await (await t.request(url.pathname + url.search)).text();
    expect(page).toMatch(/name="product"(?![^>]*checked)/);
    expect(page).toMatch(/name="invites"[^>]*checked/);
    expect(page).not.toContain("notifyEmailSecurity");
    const token = url.searchParams.get("token")!;
    const wanted = async () =>
      (
        await run(
          `SELECT notify_email_product AS p, notify_email_weekly AS w,
                    notify_email_security AS s FROM "user" WHERE id = $1`,
          [ada.id],
        )
      )[0];
    // Opening the page changed nothing.
    expect(await wanted()).toEqual({ p: true, w: false, s: true });
    const save = { token, product: false, weekly: true, invites: true, security: false };
    expect((await t.request("/api/emails", json(save))).status).toBe(200);
    expect(await wanted()).toEqual({ p: false, w: true, s: true });
    const other = { ...save, token: `u.someone.${token.split(".").at(-1)}` };
    expect((await t.request("/api/emails", json(other))).status).toBe(400);
    expect((await t.request("/api/emails", json({ ...save, token: `${token}x` }))).status).toBe(
      400,
    );
  });

  it("stops with one press of the button in Gmail", async () => {
    const ada = await t.person("ada@x.example");
    t.mails.length = 0;
    await mail(ada.email, "product_update");
    const { headers } = t.mails[0] as unknown as { headers: Record<string, string> };
    const url = new URL(headers["List-Unsubscribe"]!.slice(1, -1));
    const res = await t.request(url.pathname + url.search, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
    });
    expect(res.status).toBe(200);
    await mail(ada.email, "product_update");
    expect(t.mails).toHaveLength(1);
  });

  it("lets somebody without an account stop reminders, and keeps their first link", async () => {
    const olive = await t.person("olive@staff.example", { roles: ["owner"] });
    await olive.post("/api/admin/invites", { email: "vip@x.example", accessLevel: "admin" });
    await run(`UPDATE invite SET created_at = now() - interval '4 days'`);
    await run(`UPDATE onboarding_settings SET invite_reminders = true`);
    t.mails.length = 0;
    const remind = () => maybeSendInviteReminders(t.env, t.access(), t.fetch, { force: true });
    expect(await remind()).toMatchObject({ sent: 1 });
    const url = link("/emails");
    const page = await (await t.request(url.pathname + url.search)).text();
    expect(page).not.toContain('name="product"');
    const token = url.searchParams.get("token");
    await t.request("/api/emails", json({ token, invites: false }));
    await run(`UPDATE invite SET last_reminded_at = now() - interval '9 days'`);
    const hash = async () => (await run(`SELECT token_hash FROM invite`))[0]!.token_hash;
    const before = await hash();
    expect(await remind()).toMatchObject({ sent: 0 });
    expect(await hash()).toBe(before);
  });
});

describe("the weekly summary", () => {
  it("goes once, on Mondays, to people who run an organisation and asked", async () => {
    const ada = await t.person("ada@x.example");
    const sam = await t.person("sam@x.example");
    const org = await t.access().orgs.create({ name: "Oakfield", kind: "school", country: "GB" });
    for (const [person, role] of [
      [ada, "owner"],
      [sam, "member"],
    ] as const) {
      await t.access().orgs.setPrincipal(person.id, "external");
      await t.access().orgs.addMember(org.id, person.id, role, person.id);
    }
    await run(`UPDATE "user" SET email_verified = true`);
    t.mails.length = 0;
    const monday = new Date();
    monday.setUTCDate(monday.getUTCDate() + ((8 - monday.getUTCDay()) % 7));
    const tuesday = new Date(monday.getTime() + 86_400_000);
    await run(`UPDATE organisation_member SET created_at = $1`, [monday.toISOString()]);
    expect(await sendWeeklySummaries(ctx(), monday)).toEqual({ sent: 0 });
    await run(`UPDATE "user" SET notify_email_weekly = true`);
    expect(await sendWeeklySummaries(ctx(), tuesday)).toEqual({ sent: 0 });
    expect(await sendWeeklySummaries(ctx(), monday)).toEqual({ sent: 1 });
    expect(await sendWeeklySummaries(ctx(), monday)).toEqual({ sent: 0 });
    expect(t.mails).toHaveLength(1);
    expect(t.mails[0]).toMatchObject({ to: ada.email, subject: "Oakfield this week" });
    expect(t.mails[0]!.text).toContain("Joined: 2 people");
  });
});

describe("what they agreed to", () => {
  it("keeps each change of mind about analytics, with its date", async () => {
    const ada = await t.person("ada@x.example");
    for (const allowed of [true, true, false]) {
      expect((await ada.post("/api/me/analytics-choice", { allowed })).status).toBe(200);
    }
    const page = await (await ada.get("/privacy")).text();
    expect(page).toContain("Analytics turned off");
    expect(page).toContain("Analytics allowed");
    expect(await run(`SELECT 1 FROM analytics_choice`)).toHaveLength(2);
    expect((await ada.post("/api/me/analytics-choice", { allowed: "yes" })).status).toBe(400);
  });
});
