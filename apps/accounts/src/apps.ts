import { languageTag, m, t } from "./i18n";
// Friendly names and launcher metadata for every LifeSmart app.
//
// Built-in seed covers the suite that always ships. Extra tiles come from
// oauth_client rows (name, icon, uri, metadata) written when an SSO client is
// registered, so a new client appears on Home without a code change.

export type LauncherAudience = "teacher" | "pupil" | "staff";
export type LauncherStatusKind = "included" | "trial" | "unavailable";

export interface AppRegistryEntry {
  id: string;
  name: string;
  description: string;
  url: string;
  stagingUrl?: string;
  icon: string;
  /** Organisation entitlement tool id. Null means every signed-in person may open it. */
  toolId: string | null;
  hosts: RegExp[];
  clients: RegExp[];
}

export interface LauncherClientRecord {
  clientId: string;
  name: string | null;
  uri: string | null;
  icon: string | null;
  metadata: unknown;
  redirectUris?: string[] | null;
  disabled?: boolean | null;
}

export interface OrgEntitlementSnapshot {
  toolId: string;
  status: string;
  endsAt: Date | string | null;
  startsAt?: Date | string | null;
  notShared?: boolean;
}

export interface LauncherApp {
  id: string;
  name: string;
  description: string;
  url: string;
  icon: string;
  status: string;
  statusKind: LauncherStatusKind;
  locked: boolean;
  ask: string | null;
  reason: string | null;
  toolId: string | null;
  clientId: string | null;
}

export interface LauncherMetadata {
  launcher: boolean;
  description?: string;
  stagingUrl?: string;
  toolId?: string | null;
  icon?: string;
}

/** Seed tiles. Hosts and client ids stay here so sign-in copy works without a DB round-trip. */
export const APP_REGISTRY: AppRegistryEntry[] = [
  {
    id: "home",
    name: "LifeSmart Home",
    description: m("Tools, lessons and resources."),
    url: "https://home.lifesmartfinance.com",
    stagingUrl: "https://home-staging.lifesmartfinance.com",
    icon: "H",
    toolId: "home",
    hosts: [/^home(-staging)?\.lifesmartfinance\.com$/],
    clients: [/^home(-staging)?$/],
  },
  {
    id: "buzzer",
    name: "Buzzer",
    description: m("Live classroom quizzes and games."),
    url: "https://www.lifesmart.live",
    stagingUrl: "https://staging.lifesmart.live",
    icon: "B",
    toolId: "live",
    hosts: [/^(www\.|staging\.)?lifesmart\.live$/, /^buzzer\.lifesmartfinance\.com$/],
    clients: [/^buzzer(-staging)?$/],
  },
  {
    id: "networth",
    name: "Net Worth Tool",
    description: m("Track assets, debts and net worth."),
    url: "https://networthtool.lifesmartfinance.com",
    stagingUrl: "https://networthtool-staging.lifesmartfinance.com",
    icon: "N",
    toolId: "networth",
    hosts: [/^networthtool(-staging)?\.lifesmartfinance\.com$/],
    clients: [/^networth(-staging)?$/],
  },
  {
    id: "spzero",
    name: "SPZero",
    description: m("Spending, saving and budgeting practice."),
    url: "https://spzero.lifesmartfinance.com",
    stagingUrl: "https://spzero-staging.lifesmartfinance.com",
    icon: "S",
    toolId: null,
    hosts: [/^spzero(-staging)?\.lifesmartfinance\.com$/],
    clients: [/^spzero(-staging)?$/],
  },
  {
    id: "quiz",
    name: "Financial Quiz",
    description: m("Quick financial literacy checks."),
    url: "https://financial-quiz.lifesmartfinance.com",
    stagingUrl: "https://staging.financial-quiz.lifesmartfinance.com",
    icon: "Q",
    toolId: "financial-quiz",
    hosts: [/^(staging\.)?financial-quiz\.lifesmartfinance\.com$/],
    clients: [/^(financial-)?quiz(-staging)?$/],
  },
  {
    id: "cafe",
    name: "Keep the Cafe Open",
    description: m("Run a cafe and balance cash flow."),
    url: "https://cafe.lifesmartfinance.com",
    stagingUrl: "https://cafe-staging.lifesmartfinance.com",
    icon: "C",
    toolId: "cafe",
    hosts: [/^cafe(-staging)?\.lifesmartfinance\.com$/],
    clients: [/^cafe(-staging)?$/],
  },
  {
    id: "calculator",
    name: "Calculator",
    description: m("Interactive money calculators."),
    url: "https://calculator.lifesmartfinance.com",
    stagingUrl: "https://calculator-staging.lifesmartfinance.com",
    icon: "£",
    toolId: null,
    hosts: [/^calculator(-staging)?\.lifesmartfinance\.com$/],
    clients: [/^calculator(-staging)?$/],
  },
];

const TEACHER_ORDER = ["buzzer", "home", "quiz", "cafe", "networth", "spzero", "calculator"];
const PUPIL_ORDER = ["networth", "spzero", "home", "quiz", "calculator", "cafe", "buzzer"];

export function launcherSlug(clientId: string): string {
  return clientId.replace(/-staging$/i, "").toLowerCase();
}

export function parseLauncherMetadata(raw: unknown): LauncherMetadata {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { launcher: true };
  const m = raw as Record<string, unknown>;
  const launcher = m.launcher !== false && m.launcher !== "false";
  const description =
    typeof m.description === "string" && m.description.trim() ? m.description.trim() : undefined;
  const stagingUrl =
    typeof m.stagingUrl === "string" && m.stagingUrl.trim() ? m.stagingUrl.trim() : undefined;
  const icon = typeof m.icon === "string" && m.icon.trim() ? m.icon.trim() : undefined;
  let toolId: string | null | undefined;
  if (m.toolId === null) toolId = null;
  else if (typeof m.toolId === "string") toolId = m.toolId.trim() || null;
  return { launcher, description, stagingUrl, toolId, icon };
}

function hostsFromUrl(url: string): RegExp[] {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return [new RegExp(`^${escaped}$`)];
  } catch {
    return [];
  }
}

function iconLetter(name: string, fallback?: string | null): string {
  const fromFallback = (fallback ?? "").trim();
  if (fromFallback && fromFallback.length <= 2) return fromFallback;
  const ch = (name || "L").trim().charAt(0);
  return ch ? ch.toUpperCase() : "L";
}

function launchUrlFromRedirects(redirectUris: string[] | null | undefined): string | null {
  for (const raw of redirectUris ?? []) {
    try {
      return new URL(raw).origin;
    } catch {
      // skip
    }
  }
  return null;
}

/** Merge SSO clients onto the seed. A new client with launcher metadata becomes a tile. */
export function registryFromClients(clients: readonly LauncherClientRecord[]): AppRegistryEntry[] {
  const byId = new Map<string, AppRegistryEntry>(APP_REGISTRY.map((app) => [app.id, { ...app }]));
  for (const client of clients) {
    if (!client.clientId || client.disabled) continue;
    const meta = parseLauncherMetadata(client.metadata);
    if (!meta.launcher) continue;
    const id = launcherSlug(client.clientId);
    const existing = byId.get(id);
    const url =
      client.uri?.trim() || launchUrlFromRedirects(client.redirectUris) || existing?.url || "";
    if (!url) continue;
    const name = (client.name || existing?.name || id).replace(/\s*\(staging\)\s*$/i, "").trim();
    const next: AppRegistryEntry = {
      id,
      name,
      description:
        meta.description || existing?.description || m("Open with your LifeSmart account."),
      url: existing?.url && client.uri ? client.uri : url,
      stagingUrl: meta.stagingUrl || existing?.stagingUrl,
      icon: iconLetter(name, meta.icon || client.icon || existing?.icon),
      toolId: meta.toolId !== undefined ? meta.toolId : (existing?.toolId ?? null),
      hosts: existing?.hosts?.length ? existing.hosts : hostsFromUrl(url),
      clients: existing?.clients?.length
        ? existing.clients
        : [new RegExp(`^${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(-staging)?$`)],
    };
    if (client.uri) next.url = client.uri;
    byId.set(id, next);
  }
  return [...byId.values()];
}

function pickUrl(entry: AppRegistryEntry, staging: boolean): string {
  if (staging && entry.stagingUrl) return entry.stagingUrl;
  return entry.url;
}

/** "Net Worth Tool" for a redirect URL or OIDC client id we know, else null. */
export function appNameFor(
  redirect: string | null | undefined,
  clientId?: string | null,
  registry: readonly AppRegistryEntry[] = APP_REGISTRY,
): string | null {
  if (clientId) {
    for (const app of registry) {
      if (app.clients.some((re) => re.test(clientId))) return app.name;
    }
  }
  if (!redirect) return null;
  try {
    const host = new URL(redirect).hostname.toLowerCase();
    for (const app of registry) {
      if (app.hosts.some((re) => re.test(host))) return app.name;
    }
  } catch {
    // not a URL
  }
  return null;
}

function titleFromSlug(id: string): string {
  const words = id
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return words.join(" ") || "LifeSmart app";
}

export interface ConsentApp {
  name: string;
  icon: string;
}

/**
 * Friendly name and icon for the OIDC consent page.
 * Looks up registered SSO clients first, then the seed registry.
 * Never returns a raw client id.
 */
export function consentAppFor(
  clientId: string | null | undefined,
  clients: readonly LauncherClientRecord[] = [],
  registry: readonly AppRegistryEntry[] = APP_REGISTRY,
): ConsentApp | null {
  if (!clientId) return null;
  const row = clients.find((c) => c.clientId === clientId && !c.disabled);
  if (row) {
    const meta = parseLauncherMetadata(row.metadata);
    const named = (row.name || "").replace(/\s*\(staging\)\s*$/i, "").trim();
    const name = named || titleFromSlug(launcherSlug(row.clientId));
    return { name, icon: iconLetter(name, meta.icon || row.icon) };
  }
  const merged = registryFromClients(clients);
  const fromMerged = appNameFor(null, clientId, merged.length ? merged : registry);
  if (fromMerged) {
    const entry = (merged.length ? merged : registry).find((a) =>
      a.clients.some((re) => re.test(clientId)),
    );
    return { name: fromMerged, icon: entry?.icon ?? iconLetter(fromMerged) };
  }
  const fromSeed = appNameFor(null, clientId, registry);
  if (fromSeed) {
    const entry = registry.find((a) => a.clients.some((re) => re.test(clientId)));
    return { name: fromSeed, icon: entry?.icon ?? iconLetter(fromSeed) };
  }
  return null;
}

export function audienceFromIdentity(input: {
  principal?: "employee" | "external" | null;
  roleNames?: readonly string[];
  permissions?: readonly string[];
}): LauncherAudience {
  const names = (input.roleNames ?? []).join(" ").toLowerCase();
  if (/\bpupil\b|\bstudent\b|\blearner\b/.test(names)) return "pupil";
  if (/\bteacher\b|\btutor\b/.test(names)) return "teacher";
  const perms = input.permissions ?? [];
  if (
    perms.some(
      (p) => p.startsWith("live.") || p.startsWith("buzzer.") || p.includes("sessions.host"),
    )
  ) {
    return "teacher";
  }
  if (input.principal === "external") return "pupil";
  return "staff";
}

export function sortLauncherApps<T extends { id: string }>(
  apps: T[],
  audience: LauncherAudience,
): T[] {
  const order = audience === "teacher" ? TEACHER_ORDER : audience === "pupil" ? PUPIL_ORDER : null;
  if (!order) return [...apps];
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...apps].sort((a, b) => {
    const aa = rank.has(a.id) ? (rank.get(a.id) as number) : 1000;
    const bb = rank.has(b.id) ? (rank.get(b.id) as number) : 1000;
    if (aa !== bb) return aa - bb;
    return a.id.localeCompare(b.id);
  });
}

export function trialChip(
  endsAt: Date | string | null | undefined,
  now = new Date(),
): string | null {
  if (!endsAt) return t("Trial");
  const end = endsAt instanceof Date ? endsAt : new Date(endsAt);
  if (Number.isNaN(end.getTime())) return t("Trial");
  if (end.getTime() <= now.getTime()) return null;
  const label = end.toLocaleDateString(languageTag(), {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return t`Trial ends ${label}`;
}

export function accessForApp(
  entry: AppRegistryEntry,
  ctx: {
    principal: "employee" | "external" | null;
    entitlements: readonly OrgEntitlementSnapshot[];
    organisationName?: string | null;
    now?: Date;
  },
): Pick<LauncherApp, "status" | "statusKind" | "locked" | "ask" | "reason"> {
  const askName = ctx.organisationName?.trim()
    ? t`${ctx.organisationName.trim()} admin`
    : t("your organisation admin");
  if (!entry.toolId || ctx.principal !== "external") {
    return {
      status: t("Included"),
      statusKind: "included",
      locked: false,
      ask: null,
      reason: null,
    };
  }
  const now = ctx.now ?? new Date();
  const row = ctx.entitlements.find((e) => e.toolId === entry.toolId);
  if (!row) {
    return {
      status: t("Not available"),
      statusKind: "unavailable",
      locked: true,
      ask: askName,
      reason: t`${entry.name} is not included for your organisation. Ask ${askName} to turn it on.`,
    };
  }
  if (row.status === "paused") {
    return {
      status: t("Not available"),
      statusKind: "unavailable",
      locked: true,
      ask: askName,
      reason: t`${entry.name} is paused for your organisation. Ask ${askName} to switch it back on.`,
    };
  }
  const start = row.startsAt ? new Date(row.startsAt) : null;
  const end = row.endsAt ? new Date(row.endsAt) : null;
  if (start && !Number.isNaN(start.getTime()) && start.getTime() > now.getTime()) {
    return {
      status: t("Not available"),
      statusKind: "unavailable",
      locked: true,
      ask: askName,
      reason: t`${entry.name} is not available yet. Ask ${askName} if you need it sooner.`,
    };
  }
  if (end && !Number.isNaN(end.getTime()) && end.getTime() <= now.getTime()) {
    return {
      status: t("Not available"),
      statusKind: "unavailable",
      locked: true,
      ask: askName,
      reason: t`The ${entry.name} trial has ended. Ask ${askName} to renew access.`,
    };
  }
  if (row.notShared) {
    return {
      status: t("Not available"),
      statusKind: "unavailable",
      locked: true,
      ask: askName,
      reason: t`${entry.name} is only shared with some people. Ask ${askName} to add you.`,
    };
  }
  if (row.status === "trial") {
    return {
      status: trialChip(row.endsAt, now) ?? t("Trial"),
      statusKind: "trial",
      locked: false,
      ask: null,
      reason: null,
    };
  }
  if (row.status === "active") {
    return {
      status: t("Included"),
      statusKind: "included",
      locked: false,
      ask: null,
      reason: null,
    };
  }
  return {
    status: t("Not available"),
    statusKind: "unavailable",
    locked: true,
    ask: askName,
    reason: t`${entry.name} is not available. Ask ${askName} for access.`,
  };
}

export function buildLauncherApps(input: {
  clients?: readonly LauncherClientRecord[];
  principal: "employee" | "external" | null;
  entitlements: readonly OrgEntitlementSnapshot[];
  organisationName?: string | null;
  roleNames?: readonly string[];
  permissions?: readonly string[];
  staging?: boolean;
  now?: Date;
}): LauncherApp[] {
  const registry = registryFromClients(input.clients ?? []);
  const audience = audienceFromIdentity({
    principal: input.principal,
    roleNames: input.roleNames,
    permissions: input.permissions,
  });
  const apps = registry.map((entry) => {
    const access = accessForApp(entry, input);
    const matching = (input.clients ?? []).find((c) => launcherSlug(c.clientId) === entry.id);
    return {
      id: entry.id,
      name: entry.name,
      description: t(entry.description),
      url: pickUrl(entry, Boolean(input.staging)),
      icon: entry.icon,
      toolId: entry.toolId,
      clientId: matching?.clientId ?? null,
      ...access,
    };
  });
  return sortLauncherApps(apps, audience);
}

export function isStagingAccountsUrl(accountsUrl: string | undefined): boolean {
  return /staging/i.test(accountsUrl ?? "");
}

export const TOP_PWA_SHORTCUTS = ["buzzer", "networth", "spzero", "home"] as const;
