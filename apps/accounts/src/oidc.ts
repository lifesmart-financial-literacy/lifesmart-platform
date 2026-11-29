// Helpers shared by the OIDC provider config and scripts/oidc-client.mjs.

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
