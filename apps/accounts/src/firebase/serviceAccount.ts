import { SignJWT, importPKCS8 } from "jose";
import type { Env } from "../env";

export interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

/** Parses FIREBASE_SERVICE_ACCOUNTS ({ "<projectId>": <service account JSON> }). Never logs values. */
export function serviceAccounts(env: Env): Map<string, ServiceAccount> {
  const out = new Map<string, ServiceAccount>();
  if (!env.FIREBASE_SERVICE_ACCOUNTS) return out;
  let parsed: unknown;
  try {
    parsed = JSON.parse(env.FIREBASE_SERVICE_ACCOUNTS);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNTS is not valid JSON");
  }
  if (!parsed || typeof parsed !== "object") return out;
  for (const [projectId, raw] of Object.entries(parsed as Record<string, unknown>)) {
    const sa = (typeof raw === "string" ? JSON.parse(raw) : raw) as Partial<ServiceAccount>;
    if (sa?.client_email && sa.private_key) {
      out.set(projectId, {
        project_id: sa.project_id ?? projectId,
        client_email: sa.client_email,
        private_key: sa.private_key,
      });
    }
  }
  return out;
}

const CUSTOM_TOKEN_AUDIENCE =
  "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit";

/**
 * Mints a Firebase Auth custom token (what firebase-admin's createCustomToken does),
 * using WebCrypto so it runs on Workers. Valid for 1 hour, the Firebase maximum.
 */
export async function createCustomToken(
  sa: ServiceAccount,
  uid: string,
  claims?: Record<string, unknown>,
  now: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  if (!uid || uid.length > 128) throw new Error("uid must be 1-128 characters");
  const key = await importPKCS8(sa.private_key, "RS256");
  const payload: Record<string, unknown> = { uid };
  if (claims && Object.keys(claims).length > 0) payload.claims = claims;
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setSubject(sa.client_email)
    .setAudience(CUSTOM_TOKEN_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
}

/** OAuth2 access token for the service account (JWT bearer grant). */
export async function accessToken(
  sa: ServiceAccount,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const key = await importPKCS8(sa.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({
    scope:
      "https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/cloud-platform",
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status})`);
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) throw new Error("Google token exchange returned no access_token");
  return body.access_token;
}

/**
 * Finds the Firebase uid for an email in a project (Identity Toolkit accounts:lookup).
 * Only call this for emails the accounts service has verified, otherwise anyone could
 * sign up with someone else's address and inherit their Firestore data.
 */
export async function lookupUidByEmail(
  sa: ServiceAccount,
  email: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const token = await accessToken(sa, fetchImpl);
  const res = await fetchImpl(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/accounts:lookup`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ email: [email] }),
    },
  );
  if (!res.ok) throw new Error(`Firebase accounts:lookup failed (${res.status})`);
  const body = (await res.json()) as { users?: { localId: string }[] };
  return body.users?.[0]?.localId ?? null;
}

/**
 * Creates the Firebase Auth user a LifeSmart account will sign in as, carrying its
 * (verified) email, so apps whose Firestore rules read `request.auth.token.email`
 * (Financial Quiz self-registration) work after a custom-token sign-in. Without this,
 * signInWithCustomToken creates an email-less user. Only call for verified emails.
 * Returns "exists" when the uid is already taken (nothing to do) and "email-taken"
 * when another Firebase user already has the email (the caller keeps the email-less uid).
 */
export async function createFirebaseUser(
  sa: ServiceAccount,
  user: { localId: string; email: string; displayName?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<"created" | "exists" | "email-taken"> {
  const token = await accessToken(sa, fetchImpl);
  const res = await fetchImpl(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/accounts`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        localId: user.localId,
        email: user.email,
        emailVerified: true,
        ...(user.displayName ? { displayName: user.displayName } : {}),
      }),
    },
  );
  if (res.ok) return "created";
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  const message = body.error?.message ?? "";
  if (message.startsWith("DUPLICATE_LOCAL_ID")) return "exists";
  if (message.startsWith("EMAIL_EXISTS")) return "email-taken";
  throw new Error(`Firebase accounts create failed (${res.status})`);
}

/**
 * Persists custom claims on the Firebase user so they survive ID-token refresh.
 * `signInWithCustomToken` only puts additional claims on the first ID token;
 * later refreshes read `customAttributes` from the user record. Best-effort:
 * a failure here must not block minting the custom token. Custom attributes
 * are capped at 1000 bytes by Firebase.
 */
export async function setCustomUserClaims(
  sa: ServiceAccount,
  uid: string,
  claims: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const attributes = JSON.stringify(claims);
  if (attributes.length > 1000) {
    throw new Error("Firebase customAttributes exceed 1000 bytes");
  }
  const token = await accessToken(sa, fetchImpl);
  const res = await fetchImpl(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/accounts:update`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ localId: uid, customAttributes: attributes }),
    },
  );
  if (!res.ok) throw new Error(`Firebase accounts:update failed (${res.status})`);
}
