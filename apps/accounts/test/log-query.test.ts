import { describe, expect, it } from "vitest";
import {
  auditCsv,
  auditRowMatches,
  clampLogLimit,
  decodeLogCursor,
  emailCsv,
  emailRowMatches,
  encodeLogCursor,
  LOG_PAGE_MAX,
  pageRows,
  parseAuditFilter,
  parseEmailFilter,
} from "../src/log-query";

describe("log query helpers", () => {
  it("caps page size at 50", () => {
    expect(clampLogLimit(200)).toBe(LOG_PAGE_MAX);
    expect(clampLogLimit("9")).toBe(9);
    expect(clampLogLimit("nope")).toBe(LOG_PAGE_MAX);
  });

  it("round-trips a cursor", () => {
    const at = new Date("2026-12-24T12:00:00.000Z");
    const token = encodeLogCursor(at, "row-1");
    expect(decodeLogCursor(token)).toEqual({ at: at.toISOString(), id: "row-1" });
  });

  it("filters audit rows by actor, action, target and date", () => {
    const row = {
      id: "a1",
      actorId: "u1",
      actorEmail: "staff@lifesmartfinance.com",
      action: "user.disabled",
      target: "amy@school.org.uk",
      detail: { userId: "u2" },
      ip: "1.1.1.1",
      requestId: "ray-1",
      createdAt: new Date("2026-12-20T10:00:00.000Z"),
    };
    expect(
      auditRowMatches(row, {
        q: "",
        actor: "staff@lifesmartfinance.com",
        action: "user.disabled",
        target: "amy@school.org.uk",
        from: new Date("2026-12-19T00:00:00.000Z"),
        to: new Date("2026-12-21T00:00:00.000Z"),
        cursor: null,
      }),
    ).toBe(true);
    expect(
      auditRowMatches(row, {
        q: "",
        actor: "",
        action: "invite.created",
        target: "",
        from: null,
        to: null,
        cursor: null,
      }),
    ).toBe(false);
  });

  it("filters emails by bounced status and recipient", () => {
    const row = {
      id: "e1",
      toEmail: "amy@school.org.uk",
      fromEmail: "accounts@lifesmartfinance.com",
      subject: "You're invited",
      template: "invite",
      status: "bounced",
      error: null,
      sentAt: new Date("2026-12-20T10:00:00.000Z"),
    };
    expect(
      emailRowMatches(row, {
        q: "",
        status: "bounced",
        to: "amy@school.org.uk",
        from: null,
        toDate: null,
        cursor: null,
      }),
    ).toBe(true);
    expect(
      emailRowMatches(row, {
        q: "",
        status: "complained",
        to: "",
        from: null,
        toDate: null,
        cursor: null,
      }),
    ).toBe(false);
  });

  it("pages with a next cursor after the limit", () => {
    const rows = [
      { id: "2", createdAt: new Date("2026-12-22T00:00:00.000Z") },
      { id: "1", createdAt: new Date("2026-12-21T00:00:00.000Z") },
    ];
    const page = pageRows(rows, 1);
    expect(page.rows).toHaveLength(1);
    expect(page.nextCursor).toBeTruthy();
    expect(pageRows(rows, 2).nextCursor).toBeNull();
  });

  it("parses until as the email date end, not the recipient", () => {
    const url = new URL(
      "https://accounts.lifesmartfinance.com/api/admin/emails?to=amy@school.org.uk&until=2026-12-24T00:00:00.000Z",
    );
    const filter = parseEmailFilter(url);
    expect(filter.to).toBe("amy@school.org.uk");
    expect(filter.toDate?.toISOString()).toBe("2026-12-24T00:00:00.000Z");
  });

  it("parses audit query params", () => {
    const url = new URL(
      "https://accounts.lifesmartfinance.com/api/admin/audit?actor=staff@lifesmartfinance.com&action=user.disabled&target=amy@school.org.uk&limit=80",
    );
    const filter = parseAuditFilter(url);
    expect(filter.actor).toBe("staff@lifesmartfinance.com");
    expect(filter.action).toBe("user.disabled");
    expect(filter.target).toBe("amy@school.org.uk");
    expect(filter.limit).toBe(50);
  });

  it("writes CSV of only the supplied rows", () => {
    const csv = auditCsv([
      {
        id: "a1",
        actorId: "u1",
        actorEmail: "staff@lifesmartfinance.com",
        action: "user.disabled",
        target: "amy@school.org.uk",
        detail: { reason: "Left" },
        ip: null,
        requestId: "ray-1",
        createdAt: new Date("2026-12-20T10:00:00.000Z"),
      },
    ]);
    expect(csv).toContain("user.disabled");
    expect(csv).toContain("amy@school.org.uk");
    expect(csv).not.toContain("invite.created");
    const emails = emailCsv([
      {
        sentAt: new Date("2026-12-20T10:00:00.000Z"),
        toEmail: "amy@school.org.uk",
        fromEmail: null,
        subject: "Invite",
        template: "invite",
        status: "bounced",
        error: null,
        resendId: "re_1",
      },
    ]);
    expect(emails).toContain("bounced");
    expect(emails.split("\r\n").filter(Boolean)).toHaveLength(2);
  });
});
