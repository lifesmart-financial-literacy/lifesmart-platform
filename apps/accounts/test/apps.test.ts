import { describe, expect, it } from "vitest";
import {
  APP_REGISTRY,
  accessForApp,
  appNameFor,
  consentAppFor,
  audienceFromIdentity,
  buildLauncherApps,
  launcherSlug,
  registryFromClients,
  sortLauncherApps,
  trialChip,
} from "../src/apps";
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

describe("consent app lookup", () => {
  it("uses the seed name and icon, never the raw client id", () => {
    expect(consentAppFor("buzzer")).toEqual({ name: "Buzzer", icon: "B" });
    expect(consentAppFor("networth-staging")?.name).toBe("Net Worth Tool");
  });

  it("uses a registered SSO client even when it is not in the seed list", () => {
    const app = consentAppFor("ledger-staging", [
      {
        clientId: "ledger-staging",
        name: "Ledger (staging)",
        uri: "https://ledger-staging.lifesmartfinance.com",
        icon: "L",
        metadata: { launcher: true },
      },
    ]);
    expect(app).toEqual({ name: "Ledger", icon: "L" });
  });

  it("returns nothing for an unregistered client so the page can warn", () => {
    expect(consentAppFor("test")).toBeNull();
    expect(consentAppFor("")).toBeNull();
  });
});

describe("launcher registry", () => {
  it("includes the seven suite apps", () => {
    expect(APP_REGISTRY.map((a) => a.id)).toEqual([
      "home",
      "buzzer",
      "networth",
      "spzero",
      "quiz",
      "cafe",
      "calculator",
    ]);
  });

  it("adds a tile when a new SSO client is registered, without editing the seed", () => {
    const merged = registryFromClients([
      {
        clientId: "ledger-staging",
        name: "Ledger (staging)",
        uri: "https://ledger-staging.lifesmartfinance.com",
        icon: "L",
        metadata: {
          launcher: true,
          description: "School finance ledgers.",
          stagingUrl: "https://ledger-staging.lifesmartfinance.com",
        },
        redirectUris: ["https://ledger-staging.lifesmartfinance.com/api/auth/callback/lifesmart"],
      },
    ]);
    const extra = merged.find((a) => a.id === "ledger");
    expect(extra).toMatchObject({
      name: "Ledger",
      description: "School finance ledgers.",
      url: "https://ledger-staging.lifesmartfinance.com",
    });
    expect(merged.some((a) => a.id === "buzzer")).toBe(true);
  });

  it("skips a client marked --no-launcher", () => {
    const merged = registryFromClients([
      {
        clientId: "hidden",
        name: "Hidden",
        uri: "https://hidden.lifesmartfinance.com",
        icon: "X",
        metadata: { launcher: false },
      },
    ]);
    expect(merged.some((a) => a.id === "hidden")).toBe(false);
  });

  it("strips the staging suffix from client ids", () => {
    expect(launcherSlug("networth-staging")).toBe("networth");
    expect(launcherSlug("buzzer")).toBe("buzzer");
  });
});

describe("launcher access and ordering", () => {
  it("shows Included for staff even without entitlements", () => {
    const access = accessForApp(
      APP_REGISTRY.find((a) => a.id === "buzzer")!,
      {
        principal: "employee",
        entitlements: [],
      },
    );
    expect(access).toMatchObject({ status: "Included", locked: false });
  });

  it("locks tenant tools the organisation does not have", () => {
    const access = accessForApp(
      APP_REGISTRY.find((a) => a.id === "networth")!,
      {
        principal: "external",
        entitlements: [{ toolId: "live", status: "active", endsAt: null }],
        organisationName: "North School",
      },
    );
    expect(access.locked).toBe(true);
    expect(access.status).toBe("Not available");
    expect(access.ask).toBe("North School admin");
    expect(access.reason).toMatch(/North School admin/);
  });

  it("labels an active trial with the end date", () => {
    const chip = trialChip("2026-01-12T00:00:00.000Z", new Date("2026-01-01T12:00:00.000Z"));
    expect(chip).toBe("Trial ends 12 Jan");
    const access = accessForApp(
      APP_REGISTRY.find((a) => a.id === "quiz")!,
      {
        principal: "external",
        entitlements: [
          { toolId: "financial-quiz", status: "trial", endsAt: "2026-01-12T00:00:00.000Z" },
        ],
        now: new Date("2026-01-01T12:00:00.000Z"),
      },
    );
    expect(access.status).toBe("Trial ends 12 Jan");
    expect(access.statusKind).toBe("trial");
    expect(access.locked).toBe(false);
  });

  it("puts Buzzer first for teachers and Net Worth then SPZero for pupils", () => {
    expect(audienceFromIdentity({ roleNames: ["Teacher"] })).toBe("teacher");
    expect(audienceFromIdentity({ principal: "external", permissions: [] })).toBe("pupil");
    expect(
      audienceFromIdentity({ principal: "external", permissions: ["live.sessions.host"] }),
    ).toBe("teacher");
    const ids = ["home", "buzzer", "networth", "spzero"].map((id) => ({ id }));
    expect(sortLauncherApps(ids, "teacher").map((a) => a.id)).toEqual([
      "buzzer",
      "home",
      "networth",
      "spzero",
    ]);
    expect(sortLauncherApps(ids, "pupil").map((a) => a.id)).toEqual([
      "networth",
      "spzero",
      "home",
      "buzzer",
    ]);
  });

  it("builds tiles from clients plus entitlements", () => {
    const apps = buildLauncherApps({
      principal: "external",
      entitlements: [{ toolId: "live", status: "active", endsAt: null }],
      organisationName: "North School",
      permissions: ["live.sessions.host"],
      clients: [
        {
          clientId: "reports",
          name: "Reports",
          uri: "https://reports.lifesmartfinance.com",
          icon: "R",
          metadata: { launcher: true, description: "Class reports." },
        },
      ],
    });
    const buzzer = apps.find((a) => a.id === "buzzer")!;
    const networth = apps.find((a) => a.id === "networth")!;
    const reports = apps.find((a) => a.id === "reports")!;
    expect(buzzer.locked).toBe(false);
    expect(networth.locked).toBe(true);
    expect(reports).toMatchObject({
      name: "Reports",
      url: "https://reports.lifesmartfinance.com",
      locked: false,
    });
    expect(apps[0]?.id).toBe("buzzer");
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
