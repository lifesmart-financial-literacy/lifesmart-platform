import { describe, expect, it } from "vitest";
import { appNameFor } from "../src/apps";
import { memoryLinkStore } from "../src/links";

describe("app names on the sign-in page", () => {
  it("names a known redirect host", () => {
    expect(appNameFor("https://home.lifesmartfinance.com/profile")).toBe("LifeSmart Home");
    expect(appNameFor("https://networthtool.lifesmartfinance.com/")).toBe("Net Worth Tool");
    expect(appNameFor("https://www.lifesmart.live/room")).toBe("Buzzer");
    expect(appNameFor("https://cafe.lifesmartfinance.com/?host=1")).toBe("Keep the Cafe Open");
    expect(appNameFor("https://cafe-staging.lifesmartfinance.com/")).toBe("Keep the Cafe Open");
  });

  it("names a known OIDC client before the redirect", () => {
    expect(appNameFor("https://evil.example", "buzzer")).toBe("Buzzer");
    expect(appNameFor("https://evil.example", "networth-staging")).toBe("Net Worth Tool");
  });

  it("returns nothing for an unknown or broken address", () => {
    expect(appNameFor("https://example.com")).toBeNull();
    expect(appNameFor("not a url")).toBeNull();
    expect(appNameFor(null)).toBeNull();
  });
});

describe("firebase link memory store", () => {
  it("keeps the first uid for a user and project", async () => {
    const store = memoryLinkStore();
    expect(await store.get("u1", "home")).toBeNull();
    expect(await store.put("u1", "home", "fb-1")).toBe("fb-1");
    expect(await store.put("u1", "home", "fb-2")).toBe("fb-1");
    expect(await store.get("u1", "home")).toBe("fb-1");
  });

  it("refuses to attach one firebase uid to two accounts", async () => {
    const store = memoryLinkStore();
    await store.put("u1", "home", "fb-1");
    await expect(store.put("u2", "home", "fb-1")).rejects.toThrow(/already linked/);
  });
});
