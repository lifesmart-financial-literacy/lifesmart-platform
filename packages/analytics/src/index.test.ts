// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EVENT_SCHEMAS,
  getAnalytics,
  initAnalytics,
  normalizeGa4Id,
  resetAnalytics,
  sanitizePath,
  track,
  validateEvent,
} from "./index.js";

const GA = "G-TEST123456";

function gtagCalls(name: string) {
  const layer = (window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer ?? [];
  return layer.map((a) => Array.from(a)).filter((a) => a[0] === name);
}
function events() {
  return gtagCalls("event");
}

beforeEach(() => {
  resetAnalytics();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document.cookie = "ls_consent=; Max-Age=0; Path=/";
  delete (window as unknown as Record<string, unknown>).dataLayer;
  delete (window as unknown as Record<string, unknown>).gtag;
  delete (navigator as unknown as Record<string, unknown>).globalPrivacyControl;
  window.history.replaceState({}, "", "/");
});
afterEach(() => resetAnalytics());

describe("sanitizePath", () => {
  it("drops origin, query and fragment", () => {
    expect(sanitizePath("https://x.test/tools/a?token=abc#frag")).toBe("/tools/a");
  });
  it("redacts id-like segments", () => {
    expect(sanitizePath("/join/K7QX2M")).toBe("/join/:id");
    expect(sanitizePath("/u/123456/report")).toBe("/u/:id/report");
    expect(sanitizePath("/p/3f2504e0-4f89-41d3-9a0c-0305e82c3301")).toBe("/p/:id");
    expect(sanitizePath("/c/jo%40school.org")).toBe("/c/:id");
  });
  it("keeps normal paths and trims the trailing slash", () => {
    expect(sanitizePath("/calculators/compound-interest/")).toBe("/calculators/compound-interest");
    expect(sanitizePath("")).toBe("/");
  });
});

describe("validateEvent", () => {
  it("accepts a valid event and drops unknown params", () => {
    const r = validateEvent("tool_started", { tool: "life-balance", entry: "home", extra: "x" });
    expect(r).toEqual({ ok: true, params: { tool: "life-balance", entry: "home" } });
  });
  it("rejects unknown events, missing and invalid params", () => {
    expect(validateEvent("made_up", {}).ok).toBe(false);
    expect(validateEvent("tool_started", {}).ok).toBe(false);
    expect(validateEvent("tool_started", { tool: "Jo Smith" }).ok).toBe(false);
    expect(validateEvent("tool_started", { tool: "jo@school.org" }).ok).toBe(false);
    expect(validateEvent("lesson_started", { lesson_id: "12345678" }).ok).toBe(false);
    expect(validateEvent("tool_completed", { tool: "x1", duration_s: -3 }).ok).toBe(false);
    expect(validateEvent("result_exported", { tool: "x1", format: "docx" }).ok).toBe(false);
  });
  it("accepts enquiry_submitted and accounts SSO events", () => {
    expect(
      validateEvent("enquiry_submitted", { org_type: "school", enquiry_kind: "quote" }),
    ).toEqual({ ok: true, params: { org_type: "school", enquiry_kind: "quote" } });
    expect(
      validateEvent("enquiry_submitted", { org_type: "person", enquiry_kind: "quote" }).ok,
    ).toBe(false);
    expect(validateEvent("sso_authorize", { client: "buzzer", outcome: "allow" })).toEqual({
      ok: true,
      params: { client: "buzzer", outcome: "allow" },
    });
    expect(validateEvent("permission_denied", { resource: "admin" })).toEqual({
      ok: true,
      params: { resource: "admin" },
    });
    expect(validateEvent("permission_denied", { resource: "jo@school.org" }).ok).toBe(false);
  });
  it("keeps every event name GA4-safe", () => {
    for (const name of Object.keys(EVENT_SCHEMAS)) {
      expect(name).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
      expect(Object.keys((EVENT_SCHEMAS as Record<string, object>)[name]!).length).toBeLessThan(20);
    }
  });
});

describe("normalizeGa4Id", () => {
  it("rejects unset and placeholder values", () => {
    for (const v of [undefined, "", "undefined", "null", "G-XXXXXXXXXX", "UA-1234-1", "G-ab"]) {
      expect(normalizeGa4Id(v)).toBeUndefined();
    }
    expect(normalizeGa4Id(` ${GA} `)).toBe(GA);
  });
});

describe("no-op without an ID", () => {
  it("touches nothing", () => {
    const client = initAnalytics({ app: "home", ga4MeasurementId: "undefined" });
    expect(client.enabled).toBe(false);
    expect(client.consent.available).toBe(false);
    track("tool_started", { tool: "calc" });
    expect(document.head.querySelector("script")).toBeNull();
    expect((window as unknown as { dataLayer?: unknown }).dataLayer).toBeUndefined();
    expect(document.getElementById("ls-consent-banner")).toBeNull();
  });
  it("is a no-op before init", () => {
    expect(() => track("tool_started", { tool: "calc" })).not.toThrow();
    expect(getAnalytics().enabled).toBe(false);
  });
});

describe("consent gate", () => {
  it("loads nothing and shows the banner until the visitor chooses", () => {
    const client = initAnalytics({ app: "calculator", ga4MeasurementId: GA });
    expect(client.consent.available).toBe(true);
    expect(document.querySelector('script[src*="googletagmanager"]')).toBeNull();
    const banner = document.querySelector('[data-testid="consent-banner"]') as HTMLElement;
    expect(banner).not.toBeNull();
    expect(document.documentElement.getAttribute("data-ls-consent-banner")).toBe("open");
    expect(banner.style.border).not.toBe("");
    expect(banner.style.flexWrap).toBe("nowrap");
    expect(banner.style.maxHeight).toBe("96px");
    expect(banner.textContent).toContain("Anonymous usage counts?");
    const accept = document.querySelector('[data-testid="consent-accept"]') as HTMLButtonElement;
    const decline = document.querySelector('[data-testid="consent-decline"]') as HTMLButtonElement;
    expect(accept.textContent).toBe("Accept");
    expect(decline.textContent).toBe("Decline");
    expect(accept.style.minHeight).toBe("44px");
    expect(decline.style.minHeight).toBe("44px");
    expect(accept.style.cssText).toBe(decline.style.cssText);
    expect(document.documentElement.style.getPropertyValue("--ls-consent-reserve")).not.toBe("");
    track("tool_started", { tool: "compound-interest" });
    expect(events()).toHaveLength(0);
  });

  it("loads GA4 with Consent Mode and a clean page_view after opt-in", () => {
    window.history.replaceState({}, "", "/tools/a?email=jo@x.org#top");
    initAnalytics({ app: "calculator", ga4MeasurementId: GA });
    (document.querySelector('[data-testid="consent-accept"]') as HTMLButtonElement).click();
    const script = document.querySelector('script[src*="googletagmanager"]') as HTMLScriptElement;
    expect(script.src).toContain(`id=${GA}`);
    const defaults = gtagCalls("consent").find((c) => c[1] === "default")!;
    expect(defaults[2]).toMatchObject({ ad_storage: "denied", analytics_storage: "denied" });
    expect(gtagCalls("consent").some((c) => c[1] === "update")).toBe(true);
    const cfg = gtagCalls("config")[0]!;
    expect(cfg[2]).toMatchObject({ send_page_view: false, allow_google_signals: false });
    // We send the entry page_view ourselves, with the redacted path.
    expect(events()).toHaveLength(1);
    expect(events()[0]![2]).toMatchObject({ path: "/tools/a" });
    const sets = gtagCalls("set").map((c) => JSON.stringify(c));
    expect(sets.some((s) => s.includes("email="))).toBe(false);
    // The redacted location (and our standing params) must be set before the tag configures, or
    // the automatic page_view would carry the raw URL.
    const layer = ((window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer ?? []).map(
      (a) => Array.from(a),
    );
    const firstSet = layer.findIndex((a) => a[0] === "set");
    const firstConfig = layer.findIndex((a) => a[0] === "config");
    // Consent is granted before the tag configures, so the automatic page_view is not cookieless.
    const firstUpdate = layer.findIndex((a) => a[0] === "consent" && a[1] === "update");
    expect(firstUpdate).toBeGreaterThanOrEqual(0);
    expect(firstUpdate).toBeLessThan(firstConfig);
    expect(firstSet).toBeGreaterThanOrEqual(0);
    expect(firstSet).toBeLessThan(firstConfig);
    expect(layer[firstSet]![1]).toMatchObject({
      page_location: `${window.location.origin}/tools/a`,
      page_referrer: "",
      app: "calculator",
      audience: "public",
    });
    expect(document.cookie).toContain("ls_consent=v1.a1");
    expect(document.getElementById("ls-consent-banner")).toBeNull();
  });

  it("offers a settings button after a choice so visitors can change their mind", () => {
    initAnalytics({ app: "marketing", ga4MeasurementId: GA });
    expect(document.querySelector('[data-testid="consent-settings"]')).toBeNull();
    (document.querySelector('[data-testid="consent-decline"]') as HTMLButtonElement).click();
    const link = document.querySelector('[data-testid="consent-settings"]') as HTMLButtonElement;
    expect(link).not.toBeNull();
    link.click();
    expect(document.querySelector('[data-testid="consent-banner"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="consent-settings"]')).toBeNull();
    (document.querySelector('[data-testid="consent-accept"]') as HTMLButtonElement).click();
    expect(document.querySelector('script[src*="googletagmanager"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="consent-settings"]')).not.toBeNull();
  });

  it("can hide the settings button", () => {
    document.cookie = "ls_consent=v1.a0; Path=/";
    initAnalytics({ app: "marketing", ga4MeasurementId: GA, settingsLink: false });
    expect(document.querySelector('[data-testid="consent-settings"]')).toBeNull();
  });

  it("remembers a decline and never loads GA4", () => {
    initAnalytics({ app: "marketing", ga4MeasurementId: GA });
    (document.querySelector('[data-testid="consent-decline"]') as HTMLButtonElement).click();
    track("cta_clicked", { cta_id: "book-demo", location: "hero" });
    expect(document.querySelector('script[src*="googletagmanager"]')).toBeNull();
    expect(events()).toHaveLength(0);
    resetAnalytics();
    initAnalytics({ app: "marketing", ga4MeasurementId: GA });
    expect(document.getElementById("ls-consent-banner")).toBeNull();
  });

  it("revoking consent stops events and clears GA cookies", () => {
    document.cookie = "ls_consent=v1.a1; Path=/";
    document.cookie = "_ga=GA1.1.1.1; Path=/";
    const client = initAnalytics({ app: "quiz", ga4MeasurementId: GA });
    track("tool_started", { tool: "quiz" });
    const before = events().length;
    expect(before).toBeGreaterThan(0);
    client.consent.deny();
    track("tool_started", { tool: "quiz" });
    expect(events()).toHaveLength(before);
    expect(document.cookie).not.toContain("_ga=");
    expect((window as unknown as Record<string, unknown>)[`ga-disable-${GA}`]).toBe(true);
  });

  it("treats Global Privacy Control as a no and shows no banner", () => {
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true, configurable: true });
    document.cookie = "ls_consent=v1.a1; Path=/";
    const client = initAnalytics({ app: "home", ga4MeasurementId: GA });
    expect(client.consent.get()).toEqual({ analytics: false, blockedBySignal: true });
    expect(document.querySelector('script[src*="googletagmanager"]')).toBeNull();
    expect(document.getElementById("ls-consent-banner")).toBeNull();
  });

  it("never runs third-party analytics for pupils, even with stored consent", () => {
    document.cookie = "ls_consent=v1.a1; Path=/";
    const client = initAnalytics({
      app: "buzzer",
      audience: "pupil",
      ga4MeasurementId: GA,
      cloudflareBeaconToken: "a".repeat(32),
    });
    track("tool_started", { tool: "wheel" });
    expect(client.enabled).toBe(false);
    expect(document.querySelector("script")).toBeNull();
    expect(events()).toHaveLength(0);
  });

  it("does not add a second gtag.js for an ID already on the page", () => {
    const s = document.createElement("script");
    s.src = `https://www.googletagmanager.com/gtag/js?id=${GA}`;
    document.head.appendChild(s);
    document.cookie = "ls_consent=v1.a1; Path=/";
    initAnalytics({ app: "home", ga4MeasurementId: GA });
    expect(document.querySelectorAll('script[src*="googletagmanager"]')).toHaveLength(1);
    expect(gtagCalls("config")).toHaveLength(0);
  });
});

describe("embedded tools", () => {
  it("count as pupil surfaces by default", () => {
    document.cookie = "ls_consent=v1.a1; Path=/";
    const top = Object.getOwnPropertyDescriptor(window, "top");
    Object.defineProperty(window, "top", { value: {}, configurable: true });
    try {
      const client = initAnalytics({ app: "lifebalance", ga4MeasurementId: GA });
      expect(client.consent.available).toBe(false);
      track("tool_started", { tool: "life-balance" });
      expect(document.querySelector('script[src*="googletagmanager"]')).toBeNull();
    } finally {
      if (top) Object.defineProperty(window, "top", top);
    }
  });
});

describe("audienceFor (mixed surfaces)", () => {
  const audienceFor = (path: string) =>
    path === "/" || path.startsWith("/play") ? ("pupil" as const) : ("public" as const);

  it("keeps pupil routes dark and lights up public routes after consent", async () => {
    document.cookie = "ls_consent=v1.a1; Path=/";
    window.history.replaceState({}, "", "/");
    initAnalytics({ app: "buzzer", ga4MeasurementId: GA, audienceFor });
    expect(document.querySelector('script[src*="googletagmanager"]')).toBeNull();
    track("tool_started", { tool: "wheel" });
    expect(events()).toHaveLength(0);

    window.history.pushState({}, "", "/guide");
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelector('script[src*="googletagmanager"]')).not.toBeNull();
    expect(events().map((e) => (e[2] as { path: string }).path)).toEqual(["/guide"]);
    const guideSet = gtagCalls("set").find((c) =>
      (c[1] as { page_location?: string }).page_location?.endsWith("/guide"),
    );
    expect(guideSet![1]).toMatchObject({ app: "buzzer", audience: "public" });
    // A later navigation to another public page is ours to report.
    window.history.pushState({}, "", "/trust");
    await Promise.resolve();
    await Promise.resolve();
    expect(events().map((e) => (e[2] as { path: string }).path)).toEqual(["/guide", "/trust"]);

    window.history.pushState({}, "", "/play/K7QX2M");
    track("tool_started", { tool: "wheel" });
    await Promise.resolve();
    await Promise.resolve();
    expect(events()).toHaveLength(2);
    expect((window as unknown as Record<string, unknown>)[`ga-disable-${GA}`]).toBe(true);
    expect(document.getElementById("ls-consent-settings")).toBeNull();
  });

  it("ignores the Cloudflare beacon because it cannot follow the audience", () => {
    initAnalytics({
      app: "buzzer",
      cloudflareBeaconToken: "0123456789abcdef0123456789abcdef",
      audienceFor,
    });
    expect(document.querySelector('script[src*="cloudflareinsights"]')).toBeNull();
  });
});

describe("page views", () => {
  it("fires on history changes once per path", async () => {
    document.cookie = "ls_consent=v1.a1; Path=/";
    initAnalytics({ app: "home", ga4MeasurementId: GA });
    window.history.pushState({}, "", "/a/123456");
    window.history.pushState({}, "", "/a/123456?x=1");
    await Promise.resolve();
    await Promise.resolve();
    const paths = events().map((e) => (e[2] as { path: string }).path);
    expect(paths).toEqual(["/", "/a/:id"]);
  });
});

describe("cloudflare web analytics", () => {
  it("injects the cookieless beacon without any consent", () => {
    initAnalytics({ app: "marketing", cloudflareBeaconToken: "0123456789abcdef0123456789abcdef" });
    const s = document.querySelector('script[src*="cloudflareinsights"]') as HTMLScriptElement;
    expect(JSON.parse(s.getAttribute("data-cf-beacon")!)).toEqual({
      token: "0123456789abcdef0123456789abcdef",
      spa: true,
    });
    expect(document.getElementById("ls-consent-banner")).toBeNull();
  });
  it("ignores a malformed token", () => {
    const client = initAnalytics({ app: "marketing", cloudflareBeaconToken: "nope" });
    expect(client.enabled).toBe(false);
    expect(document.querySelector("script")).toBeNull();
  });
});

describe("type safety", () => {
  it("rejects bad events at compile time", () => {
    const c = vi.fn();
    // @ts-expect-error unknown event
    track("not_an_event", {});
    // @ts-expect-error missing required param
    track("tool_started", {});
    // @ts-expect-error invalid enum value
    track("result_exported", { tool: "a", format: "docx" });
    c();
  });
});
