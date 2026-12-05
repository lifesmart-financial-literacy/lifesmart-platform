import { describe, expect, it, vi } from "vitest";
import { ACCOUNTS_URLS, AccountsError, createAccountsClient, resolveAccountsUrl } from "./index.js";

const user = {
  id: "u1",
  email: "a@example.com",
  name: "A",
  image: null,
  emailVerified: false,
};

function mockFetch(status: number, body: unknown) {
  return vi.fn(async () => Response.json(body, { status }));
}

describe("resolveAccountsUrl", () => {
  it("defaults to production and maps environment names", () => {
    expect(resolveAccountsUrl(undefined)).toBe(ACCOUNTS_URLS.production);
    expect(resolveAccountsUrl("staging")).toBe(ACCOUNTS_URLS.staging);
  });
  it("normalises custom URLs to their origin", () => {
    expect(resolveAccountsUrl("http://localhost:8787/whatever")).toBe("http://localhost:8787");
  });
  it("rejects garbage", () => {
    expect(() => resolveAccountsUrl("not a url")).toThrow();
  });
});

describe("getSession", () => {
  it("returns the session with credentials included", async () => {
    const fetch = mockFetch(200, {
      authenticated: true,
      user,
      expiresAt: "2026-12-28T00:00:00.000Z",
    });
    const client = createAccountsClient({ accountsUrl: "staging", fetch });
    await expect(client.getSession()).resolves.toEqual({
      user,
      expiresAt: "2026-12-28T00:00:00.000Z",
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://staging-accounts.lifesmartfinance.com/api/session",
      expect.objectContaining({ credentials: "include" }),
    );
  });
  it("includes organisation fields only when the session has them", async () => {
    const fetch = mockFetch(200, {
      authenticated: true,
      user,
      expiresAt: "2026-12-28T00:00:00.000Z",
      principal: "external",
      org: { id: "org_north", slug: "north", name: "North", role: "member", support: false },
      entitlements: ["live"],
      organisations: [{ id: "org_north", name: "North", slug: "north", role: "member" }],
    });
    const client = createAccountsClient({ accountsUrl: "staging", fetch });
    await expect(client.getSession()).resolves.toMatchObject({
      principal: "external",
      entitlements: ["live"],
      org: { id: "org_north", support: false },
    });
  });
  it("returns null when signed out", async () => {
    const client = createAccountsClient({
      fetch: mockFetch(401, { authenticated: false, user: null }),
    });
    await expect(client.getSession()).resolves.toBeNull();
  });
  it("throws AccountsError on server errors", async () => {
    const client = createAccountsClient({ fetch: mockFetch(503, {}) });
    await expect(client.getSession()).rejects.toBeInstanceOf(AccountsError);
  });
});

describe("page URLs", () => {
  const client = createAccountsClient();
  it("adds an encoded redirect", () => {
    expect(client.signInUrl("https://home.lifesmartfinance.com/profile?tab=1")).toBe(
      "https://accounts.lifesmartfinance.com/sign-in?redirect=https%3A%2F%2Fhome.lifesmartfinance.com%2Fprofile%3Ftab%3D1",
    );
    expect(client.signUpUrl()).toBe("https://accounts.lifesmartfinance.com/sign-up");
    expect(client.signOutUrl("https://home.lifesmartfinance.com/")).toContain(
      "/sign-out?redirect=",
    );
  });
});

describe("getFirebaseToken", () => {
  it("posts the project id and returns the token", async () => {
    const fetch = mockFetch(200, { token: "t", uid: "fb1", expiresIn: 3600 });
    const client = createAccountsClient({ fetch });
    await expect(client.getFirebaseToken("lifesmart-home")).resolves.toEqual({
      token: "t",
      uid: "fb1",
      expiresIn: 3600,
    });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ projectId: "lifesmart-home" }));
  });
  it("surfaces the error code", async () => {
    const client = createAccountsClient({ fetch: mockFetch(401, { error: "UNAUTHENTICATED" }) });
    await expect(client.getFirebaseToken("lifesmart-home")).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
  });
});
