import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import type { AccessStore } from "../access";
import type { Auth } from "../auth";
import type { Sql } from "../db";
import { emailEnabled, sendAndLogMail } from "../email";
import type { Env } from "../env";
import { hashLinkToken, sixDigits } from "./tokens";

/** How long one proof lasts. Signing in counts as the first one. */
export const STEP_UP_MINUTES = 10;
const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;

export const STEP_UP_REQUIRED = {
  error: "STEP_UP_REQUIRED",
  code: "STEP_UP_REQUIRED",
  message: "Confirm it is you to continue.",
} as const;

type Session = { id: string; createdAt: Date | string };

export async function isFresh(
  sql: Sql,
  session: Session,
  minutes = STEP_UP_MINUTES,
  now = Date.now(),
): Promise<boolean> {
  if (now - new Date(session.createdAt).getTime() < minutes * 60_000) return true;
  const [row] = await sql.query(`SELECT at FROM step_up WHERE session_id = $1`, [session.id]);
  return Boolean(row) && now - new Date(row!.at as string).getTime() < minutes * 60_000;
}

const markFresh = (sql: Sql, sessionId: string, method: string) =>
  sql.query(
    `INSERT INTO step_up (session_id, method) VALUES ($1, $2)
     ON CONFLICT (session_id) DO UPDATE SET method = EXCLUDED.method, at = now()`,
    [sessionId, method],
  );

export interface StepUpMethods {
  password: boolean;
  totp: boolean;
  passkey: boolean;
  /** Offered only when there is nothing stronger. */
  email: boolean;
}

interface Passkey {
  credentialID: string;
  publicKey: string;
  counter: number;
  transports?: string | null;
}

export async function methodsFor(auth: Auth, env: Env, userId: string): Promise<StepUpMethods> {
  const ctx = await auth.$context;
  const [user, accounts, passkeys] = await Promise.all([
    ctx.internalAdapter.findUserById(userId),
    ctx.internalAdapter.findAccounts(userId),
    ctx.adapter.count({ model: "passkey", where: [{ field: "userId", value: userId }] }),
  ]);
  const password = accounts.some((a) => a.providerId === "credential" && a.password);
  const totp = Boolean((user as { twoFactorEnabled?: boolean } | null)?.twoFactorEnabled);
  const passkey = passkeys > 0;
  return { password, totp, passkey, email: !password && !totp && emailEnabled(env) };
}

async function putChallenge(sql: Sql, userId: string, kind: string, value: string) {
  await sql.query(
    `INSERT INTO step_up_challenge (user_id, kind, value, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(mins => $4))
     ON CONFLICT (user_id, kind) DO UPDATE
       SET value = EXCLUDED.value, attempts = 0, expires_at = EXCLUDED.expires_at`,
    [userId, kind, value, CODE_MINUTES],
  );
}

/** Checks a typed code. Right once, then gone; five wrong guesses and it is gone too. */
export async function takeCode(sql: Sql, userId: string, kind: string, code: string) {
  const [row] = await sql.query(
    `UPDATE step_up_challenge SET attempts = attempts + 1
     WHERE user_id = $1 AND kind = $2 AND expires_at > now() AND attempts < $3 RETURNING value`,
    [userId, kind, MAX_ATTEMPTS],
  );
  if (!row || row.value !== (await hashLinkToken(`${userId}:${code.trim()}`))) return false;
  await dropChallenge(sql, userId, kind);
  return true;
}
const dropChallenge = (sql: Sql, userId: string, kind: string) =>
  sql.query(`DELETE FROM step_up_challenge WHERE user_id = $1 AND kind = $2`, [userId, kind]);

export async function emailCode(
  deps: { env: Env; sql: Sql; access: AccessStore; fetch: typeof fetch },
  user: { id: string },
  to: string,
  kind: string,
  why: string,
) {
  const code = sixDigits();
  await putChallenge(deps.sql, user.id, kind, await hashLinkToken(`${user.id}:${code}`));
  await sendAndLogMail(
    deps.env,
    {
      to,
      subject: `${code} is your LifeSmart code`,
      heading: `Your code is ${code}`,
      body: `${why} The code works for ${CODE_MINUTES} minutes. LifeSmart will never ask you to read it out.`,
      action: { label: "Open LifeSmart", url: deps.env.ACCOUNTS_URL },
      template: "security_code",
    },
    deps.fetch,
    deps.access,
    { userId: user.id },
  );
}

const passkeysOf = async (auth: Auth, userId: string) =>
  (await auth.$context).adapter.findMany<Passkey>({
    model: "passkey",
    where: [{ field: "userId", value: userId }],
  });
const transportsOf = (p: Passkey) =>
  (p.transports ? p.transports.split(",") : undefined) as
    ("internal" | "hybrid" | "usb" | "nfc" | "ble")[] | undefined;

export async function passkeyOptions(auth: Auth, env: Env, sql: Sql, userId: string) {
  const passkeys = await passkeysOf(auth, userId);
  const options = await generateAuthenticationOptions({
    rpID: new URL(env.ACCOUNTS_URL).hostname,
    userVerification: "required",
    allowCredentials: passkeys.map((p) => ({ id: p.credentialID, transports: transportsOf(p) })),
  });
  await putChallenge(sql, userId, "passkey", options.challenge);
  return options;
}

async function passkeyIsValid(
  auth: Auth,
  env: Env,
  sql: Sql,
  userId: string,
  response: unknown,
): Promise<boolean> {
  const id = (response as { id?: unknown } | null)?.id;
  const passkey = (await passkeysOf(auth, userId)).find((p) => p.credentialID === id);
  const [challenge] = await sql.query(
    `DELETE FROM step_up_challenge
     WHERE user_id = $1 AND kind = 'passkey' AND expires_at > now() RETURNING value`,
    [userId],
  );
  if (!passkey || !challenge) return false;
  const origin = new URL(env.ACCOUNTS_URL);
  try {
    const { verified } = await verifyAuthenticationResponse({
      response: response as Parameters<typeof verifyAuthenticationResponse>[0]["response"],
      expectedChallenge: String(challenge.value),
      expectedOrigin: origin.origin,
      expectedRPID: origin.hostname,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialID,
        publicKey: Uint8Array.from(atob(passkey.publicKey), (ch) => ch.charCodeAt(0)),
        counter: passkey.counter,
        transports: transportsOf(passkey),
      },
    });
    return verified;
  } catch {
    return false;
  }
}

/** Tries one proof. Weaker ones are refused while a stronger one is set up. */
export async function proveIdentity(
  deps: { auth: Auth; env: Env; sql: Sql },
  headers: Headers,
  session: { id: string; userId: string },
  proof: { method?: unknown; value?: unknown; response?: unknown },
): Promise<{ ok: true } | { ok: false; error: string; message: string }> {
  const methods = await methodsFor(deps.auth, deps.env, session.userId);
  const value = typeof proof.value === "string" ? proof.value : "";
  let ok = false;
  let message = "That did not match. Try again.";
  if (proof.method === "passkey" && methods.passkey) {
    message = "That passkey did not work. Try another way.";
    ok = await passkeyIsValid(deps.auth, deps.env, deps.sql, session.userId, proof.response);
  } else if (proof.method === "totp" && methods.totp) {
    message = "That code did not work. Use the newest one in your app.";
    ok = await deps.auth.api
      .verifyTOTP({ body: { code: value.replace(/\s/g, "") }, headers })
      .then(() => true)
      .catch(() => false);
  } else if (proof.method === "password" && methods.password && !methods.totp) {
    message = "That password is not right.";
    ok = await deps.auth.api
      .verifyPassword({ body: { password: value }, headers })
      .then((r) => r.status)
      .catch(() => false);
  } else if (proof.method === "email" && methods.email) {
    message = "That code did not work. Ask for a new one.";
    ok = await takeCode(deps.sql, session.userId, "email", value);
  } else {
    return { ok: false, error: "METHOD_UNAVAILABLE", message: "Choose another way to confirm." };
  }
  if (!ok) return { ok: false, error: "STEP_UP_FAILED", message };
  await markFresh(deps.sql, session.id, String(proof.method));
  return { ok: true };
}
