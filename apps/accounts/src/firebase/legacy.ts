/**
 * Lazy migration of Firebase email/password users (Home's project).
 *
 * Firebase can't hand us its password hashes from a Worker, so the first time an
 * existing Home user signs in at accounts.lifesmartfinance.com we check their password
 * against Firebase itself (Identity Toolkit signInWithPassword, the same call Home's
 * own sign-in form makes with the public web API key). If Firebase accepts it, we
 * create the LifeSmart account with that password and remember the Firebase uid.
 */
export interface LegacyUser {
  firebaseUid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}

export async function verifyLegacyPassword(
  apiKey: string,
  email: string,
  password: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LegacyUser | null> {
  const res = await fetchImpl(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: false }),
    },
  );
  if (!res.ok) return null; // wrong password, unknown user, disabled user, rate limited
  const body = (await res.json()) as {
    localId?: string;
    email?: string;
    displayName?: string;
    emailVerified?: boolean;
  };
  if (!body.localId) return null;
  return {
    firebaseUid: body.localId,
    email: (body.email ?? email).toLowerCase(),
    displayName: body.displayName ?? "",
    // signInWithPassword omits emailVerified; proving the password is what matters here.
    emailVerified: Boolean(body.emailVerified),
  };
}
