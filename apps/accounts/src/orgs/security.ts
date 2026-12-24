/**
 * The sign-in rules an organisation sets for its people. Someone in two organisations has one
 * account and one session, so the strictest of each rule applies to them everywhere.
 */
export interface OrgSecurity {
  requireMfa: boolean;
  /** Null: LifeSmart's own limits (30 days, or 14 without use). */
  maxHours: number | null;
  idleMinutes: number | null;
  /** Null: LifeSmart's own minimum. */
  passwordMin: number | null;
  /** Addresses or ranges people may sign in from. Empty: anywhere. */
  networks: string[];
  /** Passkeys are always allowed, so nobody can be left with no way in. */
  password: boolean;
  google: boolean;
  /** Everyone but the owners must come through the organisation's own sign-in. */
  sso: boolean;
  /** A trust's rules also cover its schools. */
  schools: boolean;
}

export const NO_RULES: OrgSecurity = {
  requireMfa: false,
  maxHours: null,
  idleMinutes: null,
  passwordMin: null,
  networks: [],
  password: true,
  google: true,
  sso: false,
  schools: false,
};

export const readSecurity = (raw: unknown): OrgSecurity => ({
  ...NO_RULES,
  ...((typeof raw === "string" ? JSON.parse(raw) : raw) as Partial<OrgSecurity> | null),
});

/** Every set of rules someone is under, kept apart because each network list must be satisfied. */
export interface Rules {
  requireMfa: boolean;
  maxHours: number | null;
  idleMinutes: number | null;
  passwordMin: number | null;
  networks: { name: string; list: string[] }[];
  password: boolean;
  google: boolean;
  /** Organisations that limit how people sign in, to name in messages. */
  names: string[];
  /** Organisations that insist on their own sign-in. */
  sso: string[];
}

/** Whether an organisation asks for more than LifeSmart does. */
export const hasRules = (r: Rules) =>
  Boolean(
    r.requireMfa ||
    r.maxHours ||
    r.idleMinutes ||
    r.passwordMin ||
    r.networks.length ||
    r.names.length ||
    r.sso.length,
  );

const least = (values: (number | null)[]) => {
  const set = values.filter((v): v is number => v != null);
  return set.length ? Math.min(...set) : null;
};

export function strictest(all: { name: string; security: OrgSecurity }[]): Rules {
  const rules = all.map((o) => o.security);
  const password = rules.every((r) => r.password);
  const google = rules.every((r) => r.google);
  // Two organisations can disagree. Shutting the person out of both helps neither.
  const clash = !password && !google;
  const minimums = rules.map((r) => r.passwordMin ?? 0);
  return {
    requireMfa: rules.some((r) => r.requireMfa),
    maxHours: least(rules.map((r) => r.maxHours)),
    idleMinutes: least(rules.map((r) => r.idleMinutes)),
    passwordMin: Math.max(0, ...minimums) || null,
    networks: all
      .filter((o) => o.security.networks.length)
      .map((o) => ({ name: o.name, list: o.security.networks })),
    password: password || clash,
    google: google || clash,
    names: all.filter((o) => !o.security.password || !o.security.google).map((o) => o.name),
    sso: all.filter((o) => o.security.sso).map((o) => o.name),
  };
}

// ---- Networks

/** An address as one big number, with how many bits it has. Null when it is not an address. */
function toBits(address: string): { value: bigint; size: 32 | 128 } | null {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (v4) {
    const parts = v4.slice(1).map(Number);
    if (parts.some((n) => n > 255)) return null;
    return { value: parts.reduce((sum, n) => (sum << 8n) | BigInt(n), 0n), size: 32 };
  }
  if (!/^[0-9a-f:]+$/i.test(address) || !address.includes(":")) return null;
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const [head, tail] = halves.map((h) => (h ? h.split(":") : []));
  const gap = 8 - head!.length - (tail?.length ?? 0);
  if (tail ? gap < 1 : gap !== 0) return null;
  const groups = [...head!, ...Array<string>(tail ? gap : 0).fill("0"), ...(tail ?? [])];
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
  return { value: groups.reduce((sum, g) => (sum << 16n) | BigInt(`0x${g}`), 0n), size: 128 };
}

function parseNetwork(text: string) {
  const [address, length, extra] = text.trim().split("/");
  const bits = toBits(address ?? "");
  if (!bits || extra !== undefined) return null;
  const prefix = length === undefined ? bits.size : /^\d{1,3}$/.test(length) ? Number(length) : -1;
  if (prefix < 0 || prefix > bits.size) return null;
  return { ...bits, prefix };
}

export const isNetwork = (text: string) => {
  const network = parseNetwork(text);
  // Anything wider than this is not one organisation's network.
  return Boolean(network && network.prefix >= (network.size === 32 ? 8 : 19));
};

export function inNetworks(ip: string | null | undefined, list: string[]): boolean {
  const address = toBits(ip ?? "");
  if (!address) return false;
  return list.some((text) => {
    const network = parseNetwork(text);
    if (!network || network.size !== address.size) return false;
    const shift = BigInt(network.size - network.prefix);
    return address.value >> shift === network.value >> shift;
  });
}

// ---- Enforcing

export type SignInWay = "password" | "google" | "passkey" | "sso";

/** Why this sign-in is not allowed, or null. `way` is how they proved who they are. */
export function whyNotSignIn(
  rules: Rules,
  attempt: { way: SignInWay | null; ip: string | null },
): string | null {
  const outside = rules.networks.find((n) => !inNetworks(attempt.ip, n.list));
  if (outside) {
    return `${outside.name} only allows signing in from its own network. Connect to it, then try again.`;
  }
  if (rules.sso.length && (attempt.way === "password" || attempt.way === "google")) {
    return `${rules.sso.join(" and ")} has its own sign-in. Choose "Sign in with your organisation", or use a passkey.`;
  }
  const who = rules.names.join(" and ");
  if (attempt.way === "password" && !rules.password) {
    return `${who} does not allow passwords. Sign in with ${rules.google ? "Google or " : ""}a passkey.`;
  }
  if (attempt.way === "google" && !rules.google) {
    return `${who} does not allow Google. Sign in with your password or a passkey.`;
  }
  return null;
}

/** Whether a session that is already open has outlived the rules. */
export function sessionIsOver(
  rules: Rules,
  /** `ip` is where this request came from. Leave it out for sessions on other devices. */
  session: { createdAt: Date | string; ip?: string | null },
  now = Date.now(),
): boolean {
  const { ip } = session;
  if (ip !== undefined && rules.networks.some((n) => !inNetworks(ip, n.list))) return true;
  if (rules.maxHours == null) return false;
  return now - new Date(session.createdAt).getTime() > rules.maxHours * 3_600_000;
}
