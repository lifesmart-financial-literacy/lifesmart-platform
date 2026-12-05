import { describe, expect, it, vi } from "vitest";
import {
  cutStagingAccess,
  eligibleForStaffAccessGroup,
  includeHasEmail,
  isLifesmartDomainEmail,
  patchEmailInInclude,
  restoreStagingAccess,
} from "../src/cloudflare-access";
import { makeApp, makeEnv, json, cookieFrom, ACCOUNTS } from "./helpers";

describe("cloudflare-access helpers", () => {
  it("patches email includes without dropping other rule types", () => {
    const include = [
      { email_domain: { domain: "lifesmartfinance.com" } },
      { email: { email: "a@school.org" } },
    ];
    expect(includeHasEmail(include, "a@school.org")).toBe(true);
    const removed = patchEmailInInclude(include, "a@school.org", false);
    expect(includeHasEmail(removed, "a@school.org")).toBe(false);
    expect(removed.some((r) => "email_domain" in r)).toBe(true);
    const added = patchEmailInInclude(removed, "B@School.Org", true);
    expect(includeHasEmail(added, "b@school.org")).toBe(true);
  });

  it("classifies domain emails and staff-group eligibility", () => {
    expect(isLifesmartDomainEmail("Humza@LifeSmartFinance.com")).toBe(true);
    expect(isLifesmartDomainEmail("teacher@school.org")).toBe(false);
    expect(
      eligibleForStaffAccessGroup({
        email: "teacher@school.org",
        emailVerified: true,
        role: "user",
        employeeType: "full-time",
      }),
    ).toBe(true);
    expect(
      eligibleForStaffAccessGroup({
        email: "x@lifesmartfinance.com",
        emailVerified: true,
        role: "admin",
        employeeType: "full-time",
      }),
    ).toBe(false);
  });
});

describe("cutStagingAccess / restoreStagingAccess", () => {
  it("skips cleanly when CF credentials are unset", async () => {
    const cut = await cutStagingAccess(makeEnv(), "someone@school.org");
    expect(cut).toEqual({ skipped: true, reason: "not_configured" });
    const restore = await restoreStagingAccess(makeEnv(), "someone@school.org");
    expect(restore).toEqual({ skipped: true, reason: "not_configured" });
  });

  it("removes from staff group, adds domain users to deny, and revokes sessions", async () => {
    const calls: { method: string; path: string; body?: unknown }[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const path = url.replace("https://api.cloudflare.com/client/v4", "");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path, body });
      if (path.endsWith("/access/groups") && method === "GET") {
        return Response.json({
          success: true,
          result: [
            {
              id: "staff-1",
              name: "lifesmart-registered-staff",
              include: [{ email: { email: "teacher@school.org" } }],
            },
            {
              id: "deny-1",
              name: "lifesmart-disabled-accounts",
              include: [],
            },
          ],
        });
      }
      if (method === "PUT" || method === "POST") {
        return Response.json({ success: true, result: { id: "ok", name: "x", include: [] } });
      }
      return Response.json(
        { success: false, errors: [{ message: "unexpected " + path }] },
        { status: 500 },
      );
    }) as unknown as typeof fetch;

    const env = makeEnv({
      CF_ACCOUNT_ID: "acct-1",
      CF_API_TOKEN: "token-1",
    });

    const nonDomain = await cutStagingAccess(env, "teacher@school.org", fetchImpl);
    expect(nonDomain).toMatchObject({
      skipped: false,
      removedFromStaffGroup: true,
      addedToDenyGroup: false,
      sessionsRevoked: true,
    });
    expect(calls.some((c) => c.path.includes("/revoke_user"))).toBe(true);
    const staffPut = calls.find(
      (c) => c.method === "PUT" && c.path.includes("/access/groups/staff-1"),
    );
    expect(staffPut?.body).toMatchObject({
      include: [],
    });

    calls.length = 0;
    const domain = await cutStagingAccess(env, "humza@lifesmartfinance.com", fetchImpl);
    expect(domain).toMatchObject({
      skipped: false,
      domainUser: true,
      addedToDenyGroup: true,
      sessionsRevoked: true,
    });
    const denyPut = calls.find(
      (c) => c.method === "PUT" && c.path.includes("/access/groups/deny-1"),
    );
    expect(denyPut?.body).toMatchObject({
      include: [{ email: { email: "humza@lifesmartfinance.com" } }],
    });
  });

  it("restores deny membership and optional staff group", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).replace("https://api.cloudflare.com/client/v4", "");
      const method = init?.method ?? "GET";
      if (path.endsWith("/access/groups") && method === "GET") {
        return Response.json({
          success: true,
          result: [
            { id: "staff-1", name: "lifesmart-registered-staff", include: [] },
            {
              id: "deny-1",
              name: "lifesmart-disabled-accounts",
              include: [{ email: { email: "humza@lifesmartfinance.com" } }],
            },
          ],
        });
      }
      return Response.json({ success: true, result: { id: "ok" } });
    }) as unknown as typeof fetch;

    const env = makeEnv({ CF_ACCOUNT_ID: "acct-1", CF_API_TOKEN: "token-1" });
    const restored = await restoreStagingAccess(
      env,
      "humza@lifesmartfinance.com",
      { restoreStaffGroup: true },
      fetchImpl,
    );
    expect(restored).toMatchObject({
      skipped: false,
      removedFromDenyGroup: true,
      addedToStaffGroup: false,
    });
  });

  it("records cloudflareAccess on the disable audit trail when configured", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("api.cloudflare.com")) {
        const path = url.replace("https://api.cloudflare.com/client/v4", "");
        if (path.endsWith("/access/groups") && (!init?.method || init.method === "GET")) {
          return Response.json({ success: true, result: [] });
        }
        return Response.json({ success: true, result: { id: "ok" } });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const made = makeApp(fetchImpl);
    const open = makeEnv({
      SIGNUP_MODE: "open",
      CF_ACCOUNT_ID: "acct-1",
      CF_API_TOKEN: "token-1",
    });
    const invite = makeEnv({
      SIGNUP_MODE: undefined,
      CF_ACCOUNT_ID: "acct-1",
      CF_API_TOKEN: "token-1",
    });
    await made.app.request(
      "/api/auth/sign-up/email",
      json({ email: "admin@lifesmartfinance.com", password: "correct horse battery", name: "A" }),
      open,
    );
    for (const u of made.db.user as { email: string; role?: string }[])
      if (u.email === "admin@lifesmartfinance.com") u.role = "admin";
    const admin = cookieFrom(
      await made.app.request(
        "/api/auth/sign-in/email",
        json({ email: "admin@lifesmartfinance.com", password: "correct horse battery" }),
        invite,
      ),
    );
    await made.app.request(
      "/api/auth/sign-up/email",
      json({ email: "kid@school.org", password: "correct horse battery", name: "K" }),
      open,
    );
    const kid = (made.db.user as { id: string; email: string }[]).find(
      (u) => u.email === "kid@school.org",
    )!;
    expect(
      (
        await made.app.request(
          `/api/admin/users/${kid.id}/disable`,
          json({ reason: "cut access" }, ACCOUNTS, admin),
          invite,
        )
      ).status,
    ).toBe(200);
    const row = made.access.auditRows.find((a) => a.action === "user.disabled");
    expect(row?.detail).toMatchObject({
      reason: "cut access",
      cloudflareAccess: expect.objectContaining({ skipped: false, sessionsRevoked: true }),
    });
  });
});
