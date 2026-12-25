// Helpers shared by the OIDC provider config, the admin console and scripts/oidc-client.mjs.

/**
 * How client secrets are stored: SHA-256, base64url. Explicit (instead of the plugin's
 * default) so scripts/oidc-client.mjs can register clients straight into the database.
 */
export async function hashClientSecret(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  let bin = "";
  for (const b of new Uint8Array(digest)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function newClientSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * While a secret is being replaced the column holds "new|old|until", so an app keeps signing
 * people in until it has the new one. Base64url never contains a "|".
 */
export const overlapSecret = (next: string, stored: string | null, until: number) => {
  const current = stored?.split("|")[0];
  return current ? `${next}|${current}|${until}` : next;
};
export const overlapEnds = (stored: string | null, now = Date.now()): string | null => {
  const until = Number(stored?.split("|")[2]);
  return until > now ? new Date(until).toISOString() : null;
};

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyClientSecret(
  secret: string,
  stored: string,
  now = Date.now(),
): Promise<boolean> {
  const hash = await hashClientSecret(secret);
  const [current = "", previous, until] = stored.split("|");
  if (sameText(hash, current)) return true;
  return Boolean(previous && Number(until) > now && sameText(hash, previous));
}
