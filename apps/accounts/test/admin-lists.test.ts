import { describe, expect, it } from "vitest";
import { decodeListCursor, encodeListCursor } from "../src/access";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";

const invite = makeEnv({ SIGNUP_MODE: undefined, RESEND_API_KEY: "re_test" });
const open = makeEnv({ RESEND_API_KEY: "re_test" });

async function setup() {
  const made = makeApp();
  const { app, db, access } = made;
  const res = await app.request(
    "/api/auth/sign-up/email",
    json({ email: "staff@lifesmartfinance.com", password: "correct horse battery", name: "Staff" }),
    open,
  );
  expect(res.status).toBe(200);
  for (const u of db.user as { email: string; role?: string }[]) {
    if (u.email === "staff@lifesmartfinance.com") u.role = "admin";
  }
  const signIn = await app.request(
    "/api/auth/sign-in/email",
    json({ email: "staff@lifesmartfinance.com", password: "correct horse battery" }),
    invite,
  );
  return { app, access, admin: cookieFrom(signIn) };
}

describe("admin list paging and summary", () => {
  it("round-trips list cursors", () => {
    const at = new Date("2026-01-02T03:04:05.678Z");
    const token = encodeListCursor(at, "abc-id");
    expect(decodeListCursor(token)).toEqual({ at, id: "abc-id" });
    expect(decodeListCursor("nope")).toBeNull();
  });

  it("serves a home summary in one request", async () => {
    const { app, access, admin } = await setup();
    const base = Date.now();
    for (let i = 0; i < 7; i++) {
      await access.createInvite({
        email: `person${i}@school.org.uk`,
        name: `Person ${i}`,
        invitedBy: null,
        tokenHash: `hash-${i}`,
        expiresAt: new Date(base + 86400000),
      });
      await access.recordEmail({
        toEmail: `person${i}@school.org.uk`,
        subject: `Invite ${i}`,
        template: "invite",
        status: "sent",
        sentAt: new Date(base + i * 1000),
      });
      await access.audit({
        actorId: "staff",
        actorEmail: "staff@lifesmartfinance.com",
        action: "invite.created",
        target: `person${i}@school.org.uk`,
      });
    }
    const res = await app.request("/api/admin/summary", { headers: { cookie: admin } }, invite);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      usersTotal: number;
      pendingInvites: number;
      invites: unknown[];
      emails: unknown[];
      audit: unknown[];
    };
    expect(body.usersTotal).toBeGreaterThanOrEqual(1);
    expect(body.pendingInvites).toBe(7);
    expect(body.invites).toHaveLength(5);
    expect(body.emails).toHaveLength(5);
    expect(body.audit).toHaveLength(5);
  });

  it("pages emails, audit and invites in chunks of 50", async () => {
    const { app, access, admin } = await setup();
    const base = Date.now();
    for (let i = 0; i < 55; i++) {
      const row = await access.createInvite({
        email: `p${i}@school.org.uk`,
        name: `P ${i}`,
        invitedBy: null,
        tokenHash: `tok-${i}`,
        expiresAt: new Date(base + 86400000),
      });
      const stored = access.invites.find((x) => x.id === row.id);
      if (stored) stored.createdAt = new Date(base + i * 1000);
      await access.recordEmail({
        toEmail: `p${i}@school.org.uk`,
        subject: `Mail ${i}`,
        template: "invite",
        status: "sent",
        sentAt: new Date(base + i * 1000),
      });
      await access.audit({
        actorId: "staff",
        actorEmail: "staff@lifesmartfinance.com",
        action: "invite.created",
        target: `p${i}@school.org.uk`,
      });
    }
    access.auditRows.forEach((row, i) => {
      row.createdAt = new Date(base + i * 1000);
    });

    const emails1 = (await (
      await app.request("/api/admin/emails?limit=50", { headers: { cookie: admin } }, invite)
    ).json()) as { emails: { id: string }[]; nextCursor: string | null };
    expect(emails1.emails).toHaveLength(50);
    expect(emails1.nextCursor).toBeTruthy();
    const emails2 = (await (
      await app.request(
        `/api/admin/emails?limit=50&cursor=${encodeURIComponent(emails1.nextCursor!)}`,
        { headers: { cookie: admin } },
        invite,
      )
    ).json()) as { emails: { id: string }[]; nextCursor: string | null };
    expect(emails2.emails.length).toBeGreaterThanOrEqual(5);
    expect(emails2.emails.some((e) => emails1.emails.some((a) => a.id === e.id))).toBe(false);

    const audit1 = (await (
      await app.request("/api/admin/audit?limit=50", { headers: { cookie: admin } }, invite)
    ).json()) as { entries: { action: string }[]; nextCursor: string | null };
    expect(audit1.entries).toHaveLength(50);
    expect(audit1.nextCursor).toBeTruthy();
    const audit2 = (await (
      await app.request(
        `/api/admin/audit?limit=50&cursor=${encodeURIComponent(audit1.nextCursor!)}`,
        { headers: { cookie: admin } },
        invite,
      )
    ).json()) as { entries: unknown[]; nextCursor: string | null };
    expect(audit2.entries.length).toBeGreaterThanOrEqual(5);

    const invites1 = (await (
      await app.request("/api/admin/invites?limit=50", { headers: { cookie: admin } }, invite)
    ).json()) as { invites: { id: string }[]; nextCursor: string | null };
    expect(invites1.invites).toHaveLength(50);
    expect(invites1.nextCursor).toBeTruthy();
    const invites2 = (await (
      await app.request(
        `/api/admin/invites?limit=50&cursor=${encodeURIComponent(invites1.nextCursor!)}`,
        { headers: { cookie: admin } },
        invite,
      )
    ).json()) as { invites: { id: string }[]; nextCursor: string | null };
    expect(invites2.invites.length).toBeGreaterThanOrEqual(5);
    expect(invites2.invites.some((i) => invites1.invites.some((a) => a.id === i.id))).toBe(false);
  });

  it("keeps /api/admin/me working and does not require extra list payloads", async () => {
    const { app, admin } = await setup();
    const res = await app.request("/api/admin/me", { headers: { cookie: admin } }, invite);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: { email: string }; can: { usersView: boolean } };
    expect(body.user.email).toBe("staff@lifesmartfinance.com");
    expect(body.can.usersView).toBe(true);
    expect(body).not.toHaveProperty("emails");
    expect(body).not.toHaveProperty("invites");
  });
});
