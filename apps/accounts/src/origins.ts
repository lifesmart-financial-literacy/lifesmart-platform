import type { Env } from "./env";

/**
 * Origin policy for the accounts Worker. One function decides both "may this origin
 * read /api/session with credentials" (CORS) and "may we redirect the browser here
 * after sign-in" (open-redirect guard), so the two can never drift apart.
 *
 * Allowed: https://<COOKIE_DOMAIN>, https://*.<COOKIE_DOMAIN>, ACCOUNTS_URL itself,
 * and every origin listed in EXTRA_TRUSTED_ORIGINS (exact match).
 */
export function isTrustedOrigin(env: Env, origin: string | null | undefined): boolean {
  if (!origin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.origin !== origin.replace(/\/$/, "")) return false;
  if (url.origin === new URL(env.ACCOUNTS_URL).origin) return true;
  if (extraOrigins(env).includes(url.origin)) return true;
  const domain = (env.COOKIE_DOMAIN ?? "").replace(/^\./, "").toLowerCase();
  if (!domain || url.protocol !== "https:" || url.port !== "") return false;
  const host = url.hostname.toLowerCase();
  return host === domain || host.endsWith(`.${domain}`);
}

export function extraOrigins(env: Env): string[] {
  return (env.EXTRA_TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean);
}

/** Origins handed to Better Auth's `trustedOrigins` (it supports `*.` wildcards). */
export function betterAuthTrustedOrigins(env: Env): string[] {
  const out = new Set<string>([new URL(env.ACCOUNTS_URL).origin, ...extraOrigins(env)]);
  const domain = (env.COOKIE_DOMAIN ?? "").replace(/^\./, "");
  if (domain) {
    out.add(`https://${domain}`);
    out.add(`https://*.${domain}`);
  }
  return [...out];
}

/**
 * Returns an absolute URL that is safe to redirect to, or the fallback.
 * Accepts absolute URLs on trusted origins and same-site relative paths ("/x", not "//x").
 */
export function safeRedirect(
  env: Env,
  target: string | null | undefined,
  fallback: string,
): string {
  if (!target) return fallback;
  if (target.startsWith("/") && !target.startsWith("//") && !target.startsWith("/\\")) {
    return new URL(target, env.ACCOUNTS_URL).toString();
  }
  try {
    const url = new URL(target);
    if (
      (url.protocol === "https:" || url.protocol === "http:") &&
      isTrustedOrigin(env, url.origin)
    ) {
      return url.toString();
    }
  } catch {
    // fall through
  }
  return fallback;
}
