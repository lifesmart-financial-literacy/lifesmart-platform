import { describe, expect, it } from "vitest";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";

const invite = makeEnv({ SIGNUP_MODE: undefined, RESEND_API_KEY: "re_test" });
const open = makeEnv({ SIGNUP_MODE: "open", RESEND_API_KEY: "re_test" });

function mailbox() {
  const sent: { to: string[]; subject: string; text: string }[] = [];
  let n = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://api.resend.com/emails") {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: "re_log_" + String(++n) }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { sent, fetchImpl };
}

type Users = { id: string; email: string; role?: string }[];

async function setup() {
  const box = mailbox();
  const made = makeApp(box.fetchImpl);
  const res = await made.app.request(
    "/api/auth/sign-up/email",
    json({ email: "staff@lifesmartfinance.com", password: "correct horse battery", name: "Staff" }),
    open,
  );
  expect(res.status).toBe(200);
  for (const u of made.db.user as Users)
    if (u.email === "staff@lifesmartfinance.com") u.role = "admin";
  const signIn = await made.app.request(
    "/api/auth/sign-in/email",
    json({ email: "staff@lifesmartfinance.com", password: "correct horse battery" }),
    invite,
  );
  return { ...made, box, admin: cookieFrom(signIn) };
}

describe("admin audit and email log filters", () => {
  it("pages audit rows 50 at a time and filters one person in a date range", async () => {
    const { app, admin, access } = await setup();
    for (let i = 0; i < 60; i++) {
      await access.audit({
        actorId: "staff",
        actorEmail: "staff@lifesmartfinance.com",
        action: i % 2 === 0 ? "user.disabled" : "invite.created",
        target: i === 3 ? "amy@school.org.uk" : "other@school.org.uk",
        detail: null,
      });
    }
    const recent = access.auditRows.find((row) => row.target === "amy@school.org.uk")!;
    recent.createdAt = new Date();
    const page = (await (
      await app.request("/api/admin/audit?limit=50", { headers: { cookie: admin } }, invite)
    ).json()) as { entries: { action: string }[]; nextCursor: string | null; hasMore: boolean };
    expect(page.entries).toHaveLength(50);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBeTruthy();

    const filtered = (await (
      await app.request(
        "/api/admin/audit?target=" +
          encodeURIComponent("amy@school.org.uk") +
          "&from=" +
          encodeURIComponent(new Date(Date.now() - 7 * 86400000).toISOString()),
        { headers: { cookie: admin } },
        invite,
      )
    ).json()) as { entries: { target: string; action: string }[] };
    expect(filtered.entries.length).toBeGreaterThanOrEqual(1);
    expect(filtered.entries.every((row) => row.target === "amy@school.org.uk")).toBe(true);
    expect(filtered.entries.length).toBeLessThanOrEqual(50);
  });

  it("exports only the filtered audit rows and records the export", async () => {
    const { app, admin, access } = await setup();
    await access.audit({
      actorId: "staff",
      actorEmail: "staff@lifesmartfinance.com",
      action: "user.disabled",
      target: "amy@school.org.uk",
    });
    await access.audit({
      actorId: "staff",
      actorEmail: "staff@lifesmartfinance.com",
      action: "invite.created",
      target: "other@school.org.uk",
    });
    const res = await app.request(
      "/api/admin/audit/export?action=user.disabled",
      json({}, ACCOUNTS, admin),
      invite,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/csv/);
    const csv = await res.text();
    expect(csv).toContain("user.disabled");
    expect(csv).toContain("amy@school.org.uk");
    expect(csv).not.toContain("invite.created");
    const audit = (await (
      await app.request(
        "/api/admin/audit?action=audit.exported",
        { headers: { cookie: admin } },
        invite,
      )
    ).json()) as { entries: { action: string; detail: { count: number } }[] };
    expect(audit.entries[0]?.action).toBe("audit.exported");
    expect(audit.entries[0]?.detail.count).toBe(1);
  });

  it("filters the email log by bounced status and pages at 50", async () => {
    const { app, admin, access } = await setup();
    for (let i = 0; i < 55; i++) {
      await access.recordEmail({
        toEmail: i === 1 ? "amy@school.org.uk" : "other@school.org.uk",
        subject: "Invite",
        template: "invite",
        status: i === 1 ? "bounced" : "delivered",
      });
    }
    const page = (await (
      await app.request("/api/admin/emails?limit=80", { headers: { cookie: admin } }, invite)
    ).json()) as { emails: unknown[]; hasMore: boolean };
    expect(page.emails).toHaveLength(50);
    expect(page.hasMore).toBe(true);
    const bounced = (await (
      await app.request("/api/admin/emails?status=bounced", { headers: { cookie: admin } }, invite)
    ).json()) as { emails: { to: string; status: string }[] };
    expect(bounced.emails).toHaveLength(1);
    expect(bounced.emails[0]).toMatchObject({ to: "amy@school.org.uk", status: "bounced" });
  });

  it("copies an invite link from the email log without sending another email", async () => {
    const { app, admin, box } = await setup();
    const created = await app.request(
      "/api/admin/invites",
      json({ email: "teacher@school.org.uk", name: "Teacher" }, ACCOUNTS, admin),
      invite,
    );
    expect(created.status).toBe(201);
    const sentBefore = box.sent.length;
    const emails = (await (
      await app.request("/api/admin/emails", { headers: { cookie: admin } }, invite)
    ).json()) as { emails: { id: string; inviteId: string | null }[] };
    const row = emails.emails[0]!;
    expect(row.inviteId).toBeTruthy();
    const copied = await app.request(
      `/api/admin/emails/${row.id}/invite-link`,
      json({}, ACCOUNTS, admin),
      invite,
    );
    expect(copied.status).toBe(200);
    const body = (await copied.json()) as { url: string };
    expect(body.url).toMatch(/^https:\/\/accounts\.lifesmartfinance\.com\/invite\?token=/);
    expect(box.sent.length).toBe(sentBefore);
  });

  it("drops audit rows older than the retention setting", async () => {
    const { access } = await setup();
    await access.audit({
      actorId: "staff",
      actorEmail: "staff@lifesmartfinance.com",
      action: "domain.added",
      target: "old.example",
    });
    const aged = access.auditRows.find((row) => row.target === "old.example");
    expect(aged).toBeTruthy();
    aged!.createdAt = new Date(Date.now() - 40 * 86400000);
    await access.setLogSettings({ auditRetentionDays: 30 }, "staff");
    const result = await access.purgeExpiredLogs();
    expect(result.audit).toBeGreaterThanOrEqual(1);
    expect(access.auditRows.some((row) => row.target === "old.example")).toBe(false);
  });
});
