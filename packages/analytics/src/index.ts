/**
 * @lifesmart-financial-literacy/analytics
 *
 * Consent-aware, PII-free analytics for every LifeSmart web app. See docs/adr/0001-analytics.md.
 *
 * The whole package is deliberately ONE dependency-free module so it can be vendored into any app
 * (CRA, Vite, Vue, Next) as a single generated file; see scripts/vendor.mjs.
 *
 * Rules the code enforces:
 *   - Nothing is sent unless an app configured a valid ID. With no ID, every call is a no-op.
 *   - GA4 loads only after an explicit opt-in (Consent Mode v2, "basic" mode), and never on a
 *     pupil surface. Global Privacy Control and Do Not Track count as "no".
 *   - Events are checked against a closed catalogue. Anything that fails is dropped, never sent.
 *   - URLs are reduced to a redacted path: no query string, no fragment, no id-like segments.
 */

// ---------------------------------------------------------------------------------------------
// Event catalogue (single source of truth: runtime schema + TypeScript types)
// ---------------------------------------------------------------------------------------------

type OptionalFlag = { readonly optional?: true };
type EnumSpec = { readonly kind: "enum"; readonly values: readonly string[] } & OptionalFlag;
type IdSpec = { readonly kind: "id" } & OptionalFlag;
type IntSpec = { readonly kind: "int"; readonly min: number; readonly max: number } & OptionalFlag;
type PathSpec = { readonly kind: "path" } & OptionalFlag;
type Spec = EnumSpec | IdSpec | IntSpec | PathSpec;

const id = (): IdSpec => ({ kind: "id" });
const int = (min: number, max: number): IntSpec => ({ kind: "int", min, max });
const path = (): PathSpec => ({ kind: "path" });
const oneOf = <const V extends readonly string[]>(values: V) =>
  ({ kind: "enum", values }) as { readonly kind: "enum"; readonly values: V };
const opt = <S extends Spec>(spec: S) => ({ ...spec, optional: true }) as S & { optional: true };

/**
 * Every event the suite may send. Names are snake_case, at most 40 characters and GA4-safe.
 * Add events here (and bump the package) rather than inventing ad-hoc names in an app.
 * Free text is not allowed anywhere: every parameter is an id slug, an enum, an integer or a path.
 */
export const EVENT_SCHEMAS = {
  /** Sent automatically. `path` defaults to the redacted current path. */
  page_view: { path: opt(path()) },

  // Tools (calculators, Life Balance, Net Worth, quiz, spzero...)
  tool_started: { tool: id(), entry: opt(oneOf(["direct", "home", "lesson", "link"])) },
  tool_step_completed: { tool: id(), step: int(0, 999), step_count: opt(int(1, 999)) },
  tool_completed: { tool: id(), duration_s: opt(int(0, 86_400)), steps: opt(int(0, 999)) },
  tool_error: { tool: id(), code: id() },
  result_exported: { tool: id(), format: oneOf(["pdf", "csv", "xlsx", "image", "print", "link"]) },

  // Lessons (teacher-facing and marketing surfaces only; never per-pupil)
  lesson_viewed: { lesson_id: id() },
  lesson_started: { lesson_id: id(), activity_count: opt(int(0, 99)) },
  lesson_activity_completed: {
    lesson_id: id(),
    activity_id: id(),
    duration_s: opt(int(0, 86_400)),
  },
  lesson_completed: { lesson_id: id(), duration_s: opt(int(0, 86_400)) },

  // Navigation and conversion
  cta_clicked: { cta_id: id(), location: id() },
  outbound_link_clicked: { destination: id() },
  feature_used: { feature: id(), action: opt(id()) },
  feedback_submitted: { rating: int(1, 5), tool: opt(id()) },
  /** Marketing-site enquiry form (org type + kind only; no personal details). */
  enquiry_submitted: {
    org_type: oneOf(["school", "business", "charity"]),
    enquiry_kind: oneOf(["quote", "signup"]),
  },

  // Accounts (GA4 recommended event names; method only, never an identifier)
  login: { method: oneOf(["password", "google", "code", "sso"]) },
  sign_up: { method: oneOf(["password", "google", "code", "sso"]) },
  /** OIDC consent / authorize outcome for a registered client id (slug, never a secret). */
  sso_authorize: { client: id(), outcome: oneOf(["allow", "deny"]) },
  /** Staff surface refused access; `resource` is a slug such as "admin" or "admin-users". */
  permission_denied: { resource: id() },
} as const;

export type EventName = keyof typeof EVENT_SCHEMAS;
type EventSchema<N extends EventName> = (typeof EVENT_SCHEMAS)[N];
type ParamValue<S> = S extends { kind: "enum"; values: infer V extends readonly string[] }
  ? V[number]
  : S extends { kind: "int" }
    ? number
    : string;
type OptionalKeys<E> = { [K in keyof E]: E[K] extends { optional: true } ? K : never }[keyof E];
type RequiredKeys<E> = Exclude<keyof E, OptionalKeys<E>>;

/** The parameters accepted by an event, derived from its schema. */
export type EventParams<N extends EventName> = {
  [K in RequiredKeys<EventSchema<N>>]: ParamValue<EventSchema<N>[K]>;
} & {
  [K in OptionalKeys<EventSchema<N>>]?: ParamValue<EventSchema<N>[K]>;
};

type TrackArgs<N extends EventName> =
  RequiredKeys<EventSchema<N>> extends never ? [params?: EventParams<N>] : [params: EventParams<N>];

/** Apps in the suite. Sent as the `app` parameter on every event. */
export const APP_IDS = [
  "accounts",
  "budget",
  "buzzer",
  "calculator",
  "home",
  "lifebalance",
  "marketing",
  "networth",
  "quiz",
  "spzero",
  "cafe",
] as const;
export type AppId = (typeof APP_IDS)[number];

/**
 * Who the surface is for.
 * - `public`: marketing pages and adult tools.
 * - `teacher`: teacher or admin screens.
 * - `pupil`: anything a school pupil uses. Third-party analytics NEVER runs here.
 */
export type Audience = "public" | "teacher" | "pupil";

// ---------------------------------------------------------------------------------------------
// Privacy helpers (exported so apps and tests can reuse them)
// ---------------------------------------------------------------------------------------------

const ID_RE = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GA4_ID_RE = /^G-[A-Z0-9]{6,14}$/;
const CF_TOKEN_RE = /^[a-f0-9]{32}$/;

/** True when the string looks like it identifies a person or a session. */
export function looksLikeIdentifier(value: string): boolean {
  return (
    value.includes("@") ||
    UUID_RE.test(value) ||
    /^[0-9a-f]{16,}$/i.test(value) ||
    /^\d{5,}$/.test(value) ||
    /\d{3}[\s.-]?\d{3}[\s.-]?\d{4}/.test(value)
  );
}

/**
 * Reduce a URL or path to something safe to send: no origin, no query string, no fragment, and any
 * segment that looks like an identifier (uuid, long hex, 5+ digits, email, join code) becomes `:id`.
 */
export function sanitizePath(input: string): string {
  let p = String(input ?? "");
  p = p.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "");
  p = p.split("#")[0]!.split("?")[0]!;
  if (!p.startsWith("/")) p = `/${p}`;
  const segments = p.split("/").map((segment) => {
    if (!segment) return segment;
    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      /* keep the raw segment */
    }
    if (
      looksLikeIdentifier(decoded) ||
      decoded.length > 40 ||
      // join codes and short mixed tokens such as "K7QX2M"
      (/^[A-Z0-9]{5,8}$/.test(decoded) && /\d/.test(decoded) && /[A-Z]/.test(decoded))
    ) {
      return ":id";
    }
    return segment;
  });
  const out = segments.join("/").replace(/\/{2,}/g, "/");
  return out.length > 1 ? out.replace(/\/$/, "") : out;
}

type Validation =
  { ok: true; params: Record<string, string | number> } | { ok: false; reason: string };

function validateValue(spec: Spec, value: unknown): string | number | undefined {
  switch (spec.kind) {
    case "enum":
      return typeof value === "string" && spec.values.includes(value) ? value : undefined;
    case "id":
      return typeof value === "string" &&
        value.length <= 48 &&
        ID_RE.test(value) &&
        !looksLikeIdentifier(value)
        ? value
        : undefined;
    case "int":
      return typeof value === "number" &&
        Number.isFinite(value) &&
        value >= spec.min &&
        value <= spec.max
        ? Math.round(value)
        : undefined;
    case "path":
      return typeof value === "string" ? sanitizePath(value).slice(0, 100) : undefined;
  }
}

/**
 * Check an event against the catalogue. Unknown parameters are dropped. A missing or invalid
 * parameter rejects the whole event: partial events are never sent.
 */
export function validateEvent(name: string, params: Record<string, unknown> = {}): Validation {
  const schema = (EVENT_SCHEMAS as Record<string, Record<string, Spec> | undefined>)[name];
  if (!schema) return { ok: false, reason: `unknown event "${name}"` };
  const clean: Record<string, string | number> = {};
  for (const [key, spec] of Object.entries(schema)) {
    const raw = params[key];
    if (raw === undefined || raw === null) {
      if (spec.optional) continue;
      return { ok: false, reason: `"${name}" is missing "${key}"` };
    }
    const value = validateValue(spec, raw);
    if (value === undefined) {
      return { ok: false, reason: `"${name}" has an invalid "${key}"` };
    }
    clean[key] = value;
  }
  return { ok: true, params: clean };
}

/** Treat missing, "undefined", "null" and example IDs as not configured. */
export function normalizeGa4Id(value: string | undefined | null): string | undefined {
  const v = (value ?? "").trim();
  return GA4_ID_RE.test(v) && !/^G-X+$/.test(v) ? v : undefined;
}

function normalizeCfToken(value: string | undefined | null): string | undefined {
  const v = (value ?? "").trim().toLowerCase();
  return CF_TOKEN_RE.test(v) ? v : undefined;
}

// ---------------------------------------------------------------------------------------------
// Consent store
// ---------------------------------------------------------------------------------------------

export type ConsentState = {
  /** `true` and `false` are explicit choices; `null` means the visitor has not chosen. */
  analytics: boolean | null;
  /** True when Global Privacy Control or Do Not Track forces "no". */
  blockedBySignal: boolean;
};

const CONSENT_COOKIE = "ls_consent";
const CONSENT_MAX_AGE_S = 15_552_000; // 180 days, then we ask again

function readConsentCookie(doc: Document): boolean | null {
  const match = doc.cookie.match(/(?:^|;\s*)ls_consent=v1\.a([01])(?:;|$)/);
  return match ? match[1] === "1" : null;
}

function writeConsentCookie(doc: Document, win: Window, granted: boolean, domain?: string) {
  const parts = [
    `${CONSENT_COOKIE}=v1.a${granted ? 1 : 0}`,
    `Max-Age=${CONSENT_MAX_AGE_S}`,
    "Path=/",
    "SameSite=Lax",
  ];
  if (win.location.protocol === "https:") parts.push("Secure");
  if (domain) parts.push(`Domain=${domain}`);
  doc.cookie = parts.join("; ");
}

function privacySignal(win: Window): boolean {
  const nav = win.navigator as Navigator & { globalPrivacyControl?: boolean; doNotTrack?: string };
  const legacy = (win as Window & { doNotTrack?: string }).doNotTrack;
  return nav.globalPrivacyControl === true || nav.doNotTrack === "1" || legacy === "1";
}

// ---------------------------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------------------------

export type AnalyticsConfig = {
  /** Which app this is. Sent as the `app` parameter. */
  app: AppId;
  /** Defaults to `public`. `pupil` disables all third-party analytics. */
  audience?: Audience;
  /**
   * For apps that mix surfaces (for example a classroom app whose join page is a pupil surface and
   * whose guide page is public), pick the audience from the redacted path. Evaluated at start-up
   * and on every page view, and it overrides `audience`. Because Cloudflare Web Analytics is a
   * per-document script that cannot follow the audience, `cloudflareBeaconToken` is ignored when
   * this is set.
   */
  audienceFor?: (path: string) => Audience;
  /**
   * Audience to use when the page is shown inside an iframe, for example a tool embedded in a
   * classroom lesson. Defaults to `pupil`, so embedded tools never run third-party analytics.
   */
  embeddedAudience?: Audience;
  /** GA4 measurement ID (`G-...`). Missing or malformed means GA4 is off. */
  ga4MeasurementId?: string;
  /** Cloudflare Web Analytics site token (32 hex chars). Cookieless. Optional. */
  cloudflareBeaconToken?: string;
  /** Share the consent choice across subdomains, e.g. `.lifesmartfinance.com`. */
  consentCookieDomain?: string;
  /** Link shown in the consent banner. */
  privacyUrl?: string;
  /** Show the built-in banner when the visitor has not chosen. Default true. */
  banner?: boolean;
  /**
   * Show a small "Analytics settings" button once a choice exists, so visitors can change their
   * mind. Default true; turn it off only if the app offers its own link to `openBanner()`.
   */
  settingsLink?: boolean;
  /** Send `page_view` on load and on every history change. Default true. */
  autoPageViews?: boolean;
  /** Log what would be sent and why events were dropped. */
  debug?: boolean;
};

export type AnalyticsClient = {
  /** True when at least one provider is configured for this audience. */
  readonly enabled: boolean;
  track<N extends EventName>(name: N, ...args: TrackArgs<N>): void;
  pageView(path?: string): void;
  consent: {
    /** True when a consent choice is meaningful here (GA4 configured, not a pupil surface). */
    readonly available: boolean;
    get(): ConsentState;
    grant(): void;
    deny(): void;
    onChange(listener: (state: ConsentState) => void): () => void;
    /** Show the banner again, for a "Cookie settings" footer link. */
    openBanner(): void;
  };
  setAudience(audience: Audience): void;
  destroy(): void;
};

type Gtag = (...args: unknown[]) => void;
type AnalyticsWindow = Window & {
  dataLayer?: unknown[];
  gtag?: Gtag;
  [key: `ga-disable-${string}`]: boolean | undefined;
};

const GA_SCRIPT = "https://www.googletagmanager.com/gtag/js";
const CF_SCRIPT = "https://static.cloudflareinsights.com/beacon.min.js";
const BANNER_ID = "ls-consent-banner";
const SETTINGS_ID = "ls-consent-settings";
const BANNER_RESERVE_VAR = "--ls-consent-reserve";

let current: AnalyticsClient | undefined;

const noopClient: AnalyticsClient = {
  enabled: false,
  track() {},
  pageView() {},
  consent: {
    available: false,
    get: () => ({ analytics: null, blockedBySignal: false }),
    grant() {},
    deny() {},
    onChange: () => () => {},
    openBanner() {},
  },
  setAudience() {},
  destroy() {},
};

/**
 * Start analytics for this page. Safe to call more than once (the first call wins) and safe on the
 * server (returns a no-op client). With no valid ID configured it never touches the DOM.
 */
export function initAnalytics(config: AnalyticsConfig): AnalyticsClient {
  if (current) return current;
  if (typeof window === "undefined" || typeof document === "undefined") return noopClient;
  current = createClient(config, window as unknown as AnalyticsWindow, document);
  return current;
}

/** The client from `initAnalytics`, or a no-op client before init. */
export function getAnalytics(): AnalyticsClient {
  return current ?? noopClient;
}

/** Send a catalogue event through the shared client. No-op before init or without consent. */
export function track<N extends EventName>(name: N, ...args: TrackArgs<N>): void {
  getAnalytics().track(name, ...args);
}

/** Send a `page_view`. Only needed for routers that bypass the History API. */
export function pageView(path?: string): void {
  getAnalytics().pageView(path);
}

/** Tear down the shared client (used by tests and hot reload). */
export function resetAnalytics(): void {
  current?.destroy();
  current = undefined;
}

function isFramed(win: Window): boolean {
  try {
    return win.self !== win.top;
  } catch {
    return true; // a cross-origin parent throws: we are framed
  }
}

function createClient(
  config: AnalyticsConfig,
  win: AnalyticsWindow,
  doc: Document,
): AnalyticsClient {
  const gaId = normalizeGa4Id(config.ga4MeasurementId);
  const cfToken = config.audienceFor ? undefined : normalizeCfToken(config.cloudflareBeaconToken);
  const framed = isFramed(win);
  const audienceAt = (path: string): Audience =>
    framed
      ? (config.embeddedAudience ?? "pupil")
      : config.audienceFor
        ? config.audienceFor(path)
        : (config.audience ?? "public");
  let audience: Audience = audienceAt(sanitizePath(win.location.pathname));
  const debug = config.debug === true;
  const log = (...a: unknown[]) => {
    if (debug) console.info("[ls-analytics]", ...a);
  };

  if (!gaId && !cfToken) {
    log("no GA4 measurement ID or Cloudflare token configured: analytics is off");
    return { ...noopClient, destroy() {} };
  }
  if (config.ga4MeasurementId && !gaId) {
    log("ignoring invalid GA4 measurement ID");
  }

  const signal = privacySignal(win);
  let stored = readConsentCookie(doc);
  const listeners = new Set<(s: ConsentState) => void>();
  let lastPath: string | undefined;
  let ga4Loaded = false;
  let ga4InjectedByUs = false;
  let restoreHistory: (() => void) | undefined;
  let destroyed = false;

  const state = (): ConsentState => ({
    analytics: signal ? false : stored,
    blockedBySignal: signal,
  });
  const ga4Allowed = () => !!gaId && audience !== "pupil" && !signal && stored === true;

  // ---- GA4 ------------------------------------------------------------------------------
  if (!win.gtag) {
    win.dataLayer = win.dataLayer || [];
    win.gtag = function gtag() {
      // gtag.js needs the real `arguments` object, not an array.
      // eslint-disable-next-line prefer-rest-params
      win.dataLayer!.push(arguments);
    } as Gtag;
  }
  const gtagFn: Gtag = win.gtag;

  function safeLocation() {
    const ref = doc.referrer ? new URL(doc.referrer, win.location.href).origin : "";
    return {
      page_location: `${win.location.origin}${sanitizePath(win.location.pathname)}`,
      page_referrer: ref,
    };
  }

  function ensureGa4() {
    if (!gaId || ga4Loaded) return;
    ga4Loaded = true;
    // Consent Mode v2, "basic": the tag does not load until the visitor opts in, and advertising
    // storage is denied for good.
    gtagFn("consent", "default", {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });
    // We only get here after opt-in, so grant analytics storage before the tag configures.
    // Otherwise the tag's first (automatic) page_view goes out as a consent-denied, cookieless
    // ping and the visit's entry page is not attributed.
    if (ga4Allowed()) gtagFn("consent", "update", { analytics_storage: "granted" });
    // The Google tag sends its own automatic page_view (and user_engagement) as soon as it loads,
    // using the real URL unless a location has been `set` first. `send_page_view: false` does not
    // stop it. So set the redacted location (and our standing params) BEFORE the tag loads, or a
    // query string such as ?token=... would reach Google.
    gtagFn("set", { ...safeLocation(), app: config.app, audience });
    const existing = doc.querySelector(`script[src*="googletagmanager.com/gtag/js?id=${gaId}"]`);
    if (existing) {
      log("a gtag.js script for this ID is already on the page; not adding another");
    } else {
      const s = doc.createElement("script");
      s.async = true;
      s.src = `${GA_SCRIPT}?id=${encodeURIComponent(gaId)}`;
      doc.head.appendChild(s);
      ga4InjectedByUs = true;
      gtagFn("js", new Date());
      gtagFn("config", gaId, {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        ads_data_redaction: true,
        url_passthrough: false,
        cookie_flags: "SameSite=Lax;Secure",
        cookie_expires: 34_128_000, // ~13 months
        ...safeLocation(),
      });
    }
  }

  function setGa4Granted(granted: boolean) {
    if (!gaId) return;
    win[`ga-disable-${gaId}`] = !granted;
    if (ga4Loaded) {
      gtagFn("consent", "update", { analytics_storage: granted ? "granted" : "denied" });
    }
    if (!granted) deleteGaCookies();
  }

  function deleteGaCookies() {
    const host = win.location.hostname;
    const parts = host.split(".");
    const domains = new Set<string | undefined>([undefined, host]);
    for (let i = 1; i < parts.length - 1; i++) domains.add(`.${parts.slice(i).join(".")}`);
    for (const pair of doc.cookie.split(";")) {
      const name = pair.split("=")[0]!.trim();
      if (name !== "_ga" && !name.startsWith("_ga_") && name !== "_gid") continue;
      for (const domain of domains) {
        doc.cookie = `${name}=; Max-Age=0; Path=/${domain ? `; Domain=${domain}` : ""}`;
      }
    }
  }

  function send(name: EventName, params: Record<string, string | number>) {
    syncAudience(sanitizePath(win.location.pathname));
    const payload = { ...params, app: config.app, audience };
    if (!ga4Allowed()) {
      log("dropped (no consent, pupil audience or no GA4)", name);
      return;
    }
    ensureGa4();
    gtagFn("set", { ...safeLocation(), app: config.app, audience });
    log("event", name, payload);
    gtagFn("event", name, payload);
  }

  // ---- Cloudflare Web Analytics (cookieless, no consent needed, never on pupil surfaces) -----
  function startCloudflare() {
    if (!cfToken || audience === "pupil" || signal) return;
    if (doc.querySelector(`script[src="${CF_SCRIPT}"]`)) return;
    const s = doc.createElement("script");
    s.defer = true;
    s.src = CF_SCRIPT;
    s.setAttribute("data-cf-beacon", JSON.stringify({ token: cfToken, spa: true }));
    doc.head.appendChild(s);
  }

  // ---- tracking API ---------------------------------------------------------------------
  function track<N extends EventName>(name: N, ...args: TrackArgs<N>) {
    if (destroyed) return;
    const result = validateEvent(name, (args[0] ?? {}) as Record<string, unknown>);
    if (!result.ok) {
      log("rejected", result.reason);
      return;
    }
    send(name, result.params);
  }

  function pageView(pathOverride?: string) {
    const p = sanitizePath(pathOverride ?? win.location.pathname);
    syncAudience(p);
    if (p === lastPath) return;
    lastPath = p;
    track("page_view", { path: p } as EventParams<"page_view">);
  }

  function hookHistory() {
    const h = win.history;
    const push = h.pushState.bind(h);
    const replace = h.replaceState.bind(h);
    const fire = () => queueMicrotask(() => pageView());
    h.pushState = (...a: Parameters<History["pushState"]>) => {
      push(...a);
      fire();
    };
    h.replaceState = (...a: Parameters<History["replaceState"]>) => {
      replace(...a);
      fire();
    };
    win.addEventListener("popstate", fire);
    restoreHistory = () => {
      h.pushState = push;
      h.replaceState = replace;
      win.removeEventListener("popstate", fire);
    };
  }

  // ---- consent --------------------------------------------------------------------------
  function emit() {
    const s = state();
    for (const l of [...listeners]) l(s);
  }

  function choose(granted: boolean) {
    stored = granted;
    writeConsentCookie(doc, win, granted, config.consentCookieDomain);
    removeBanner();
    showSettingsLink();
    if (granted && ga4Allowed()) {
      ensureGa4();
      setGa4Granted(true);
      lastPath = undefined;
      pageView();
    } else {
      setGa4Granted(false);
    }
    emit();
  }

  let stopBannerLayout: (() => void) | undefined;

  function removeBanner() {
    stopBannerLayout?.();
    stopBannerLayout = undefined;
    doc.getElementById(BANNER_ID)?.remove();
    doc.documentElement?.removeAttribute("data-ls-consent-banner");
    doc.documentElement?.style.removeProperty(BANNER_RESERVE_VAR);
  }

  function syncAudience(path: string) {
    if (!config.audienceFor && !framed) return;
    const next = audienceAt(path);
    if (next !== audience) applyAudience(next);
  }

  function applyAudience(next: Audience) {
    if (destroyed || next === audience) return;
    audience = next;
    if (next === "pupil") {
      setGa4Granted(false);
      removeBanner();
      doc.getElementById(SETTINGS_ID)?.remove();
      return;
    }
    if (ga4Allowed()) {
      ensureGa4();
      setGa4Granted(true);
      showSettingsLink();
    } else if (gaId && stored === null && !signal && config.banner !== false) {
      openBanner();
    } else if (stored !== null) {
      showSettingsLink();
    }
  }

  function showSettingsLink() {
    if (destroyed || !gaId || audience === "pupil" || config.settingsLink === false) return;
    if (doc.getElementById(SETTINGS_ID) || !doc.body) return;
    const b = doc.createElement("button");
    b.id = SETTINGS_ID;
    b.type = "button";
    b.textContent = "Analytics settings";
    b.setAttribute("data-testid", "consent-settings");
    b.style.cssText =
      "position:fixed;left:8px;right:auto;bottom:8px;z-index:32;max-width:min(180px,calc(100vw - 80px));" +
      "padding:6px 10px;border:1px solid rgba(255,255,255,.28);border-radius:999px;" +
      "background:rgba(17,24,39,.88);color:#e5e7eb;font:11px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;" +
      "cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 4px 14px rgba(0,0,0,.35)";
    b.addEventListener("click", () => openBanner());
    doc.body.appendChild(b);
  }

  function openBanner() {
    if (destroyed || !gaId || audience === "pupil" || signal) return;
    doc.getElementById(SETTINGS_ID)?.remove();
    stopBannerLayout = mountBanner(
      doc,
      win,
      config.privacyUrl,
      () => choose(true),
      () => choose(false),
    );
  }

  const client: AnalyticsClient = {
    get enabled() {
      return !destroyed && (!!cfToken || !!gaId) && audience !== "pupil";
    },
    track,
    pageView,
    consent: {
      get available() {
        return !destroyed && !!gaId && audience !== "pupil";
      },
      get: state,
      grant: () => choose(true),
      deny: () => choose(false),
      onChange(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      openBanner,
    },
    setAudience(next) {
      applyAudience(next);
    },
    destroy() {
      destroyed = true;
      restoreHistory?.();
      removeBanner();
      doc.getElementById(SETTINGS_ID)?.remove();
      listeners.clear();
      if (ga4InjectedByUs) {
        doc.querySelector(`script[src*="googletagmanager.com/gtag/js?id=${gaId}"]`)?.remove();
      }
    },
  };

  // ---- boot -----------------------------------------------------------------------------
  startCloudflare();
  if (audience !== "pupil" && gaId) {
    if (ga4Allowed()) {
      ensureGa4();
      setGa4Granted(true);
    } else {
      setGa4Granted(false);
      if (stored === null && !signal && config.banner !== false) {
        const show = () => openBanner();
        if (doc.readyState === "loading")
          doc.addEventListener("DOMContentLoaded", show, { once: true });
        else show();
      }
    }
  }
  if (stored !== null && !signal) {
    if (doc.body) showSettingsLink();
    else doc.addEventListener("DOMContentLoaded", showSettingsLink, { once: true });
  }
  if (config.autoPageViews !== false) {
    hookHistory();
    pageView();
  }
  log("ready", { app: config.app, audience, ga4: !!gaId, cloudflare: !!cfToken, signal });
  return client;
}

// ---------------------------------------------------------------------------------------------
// Consent banner (framework-free; equal-weight buttons; no dark patterns)
// ---------------------------------------------------------------------------------------------

function mountBanner(
  doc: Document,
  win: Window,
  privacyUrl: string | undefined,
  onYes: () => void,
  onNo: () => void,
): (() => void) | undefined {
  if (doc.getElementById(BANNER_ID)) return undefined;
  const box = doc.createElement("div");
  box.id = BANNER_ID;
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", "Analytics choice");
  box.setAttribute("data-testid", "consent-banner");
  box.style.cssText =
    "position:fixed;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom,0px));z-index:2147483000;max-width:720px;margin:0 auto;" +
    "display:flex;flex-wrap:nowrap;align-items:center;gap:8px;padding:6px 8px;border-radius:12px;max-height:96px;box-sizing:border-box;" +
    "background:#111827;color:#f9fafb;border:1px solid rgba(255,255,255,.28);" +
    "box-shadow:0 10px 28px rgba(0,0,0,.5),0 0 0 1px rgba(17,24,39,.55);" +
    "font:12px/1.25 system-ui,-apple-system,Segoe UI,Roboto,sans-serif";

  const text = doc.createElement("p");
  text.style.cssText = "margin:0;flex:1 1 auto;min-width:0";
  text.textContent = "Anonymous usage counts?";
  if (privacyUrl) {
    const a = doc.createElement("a");
    a.href = privacyUrl;
    a.textContent = " Privacy";
    a.style.cssText = "color:#93c5fd;text-decoration:underline;white-space:nowrap";
    text.appendChild(a);
  }

  const row = doc.createElement("div");
  row.style.cssText =
    "flex:0 0 auto;display:grid;grid-template-columns:1fr 1fr;gap:8px;min-width:152px;width:min(200px,46vw)";
  const button = (label: string, testId: string, handler: () => void) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.setAttribute("data-testid", testId);
    b.style.cssText =
      "min-height:44px;min-width:70px;padding:8px 10px;border-radius:8px;border:1.5px solid #f9fafb;" +
      "background:transparent;color:#f9fafb;font:600 13px/1.1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;cursor:pointer;white-space:nowrap";
    b.addEventListener("click", handler);
    return b;
  };
  row.append(button("Accept", "consent-accept", onYes), button("Decline", "consent-decline", onNo));
  box.append(text, row);
  doc.body.appendChild(box);
  doc.documentElement?.setAttribute("data-ls-consent-banner", "open");

  const layout = () => {
    if (!doc.getElementById(BANNER_ID)) return;
    const vv = win.visualViewport;
    const keyboard = vv ? Math.max(0, win.innerHeight - vv.height - vv.offsetTop) : 0;
    box.style.bottom = `calc(8px + env(safe-area-inset-bottom,0px) + ${Math.round(keyboard)}px)`;
    const height = box.getBoundingClientRect().height || 56;
    doc.documentElement.style.setProperty(
      BANNER_RESERVE_VAR,
      `${Math.ceil(height + 16 + keyboard)}px`,
    );
  };
  layout();
  const ac = new AbortController();
  const opts = { signal: ac.signal };
  win.visualViewport?.addEventListener("resize", layout, opts);
  win.visualViewport?.addEventListener("scroll", layout, opts);
  win.addEventListener("resize", layout, opts);
  return () => ac.abort();
}
