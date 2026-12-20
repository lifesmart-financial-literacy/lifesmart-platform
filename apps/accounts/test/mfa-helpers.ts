import { createHash, createSign, generateKeyPairSync, randomBytes } from "node:crypto";
import { createOTP } from "@better-auth/utils/otp";
import { expect } from "vitest";
import type { makeApp } from "./helpers";
import { ACCOUNTS, cookieFrom, json, makeEnv } from "./helpers";

export const env = makeEnv();
export const PASSWORD = "correct horse battery";
export const RP_ID = new URL(ACCOUNTS).hostname;

type Made = ReturnType<typeof makeApp>;
type Users = { id: string; email: string; role?: string; twoFactorEnabled?: boolean }[];

export const b64url = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");

// ---------- tiny CBOR (maps with int or text keys, bytes, text, ints), enough for WebAuthn
function cborHead(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  return Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
}
export function cbor(value: unknown): Buffer {
  if (typeof value === "number") {
    return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  }
  if (typeof value === "string") {
    const b = Buffer.from(value);
    return Buffer.concat([cborHead(3, b.length), b]);
  }
  if (Buffer.isBuffer(value)) {
    const bytes = value as Buffer;
    return Buffer.concat([cborHead(2, bytes.length), bytes]);
  }
  if (!(value instanceof Map)) throw new Error("unsupported CBOR value");
  const entries = [...(value as Map<number | string, unknown>).entries()];
  return Buffer.concat([
    cborHead(5, entries.length),
    ...entries.flatMap(([k, v]) => [cbor(k), cbor(v)]),
  ]);
}

/** A software passkey: makes real WebAuthn "none" attestations and ES256 assertions. */
export function virtualAuthenticator() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const credentialId = randomBytes(32);
  let counter = 0;
  const rpIdHash = createHash("sha256").update(RP_ID).digest();
  const clientData = (type: string, challenge: string, origin = ACCOUNTS) =>
    Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    credentialId: b64url(credentialId),
    register(options: { challenge: string }, origin = ACCOUNTS) {
      const cose = cbor(
        new Map<number, unknown>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, Buffer.from(jwk.x, "base64url")],
          [-3, Buffer.from(jwk.y, "base64url")],
        ]),
      );
      const idLen = Buffer.alloc(2);
      idLen.writeUInt16BE(credentialId.length);
      const authData = Buffer.concat([
        rpIdHash,
        Buffer.from([0x45]),
        Buffer.alloc(4),
        Buffer.alloc(16),
        idLen,
        credentialId,
        cose,
      ]);
      const attestationObject = cbor(
        new Map<string, unknown>([
          ["fmt", "none"],
          ["attStmt", new Map()],
          ["authData", authData],
        ]),
      );
      return {
        id: b64url(credentialId),
        rawId: b64url(credentialId),
        type: "public-key",
        response: {
          clientDataJSON: b64url(clientData("webauthn.create", options.challenge, origin)),
          attestationObject: b64url(attestationObject),
          transports: ["internal"],
        },
        clientExtensionResults: {},
      };
    },
    assert(options: { challenge: string }, origin = ACCOUNTS, tamper = false) {
      counter += 1;
      const count = Buffer.alloc(4);
      count.writeUInt32BE(counter);
      const authData = Buffer.concat([rpIdHash, Buffer.from([0x05]), count]);
      const cd = clientData("webauthn.get", options.challenge, origin);
      const signed = Buffer.concat([authData, createHash("sha256").update(cd).digest()]);
      const sig = createSign("SHA256").update(signed).sign(privateKey);
      if (tamper) sig.writeUInt8(sig.readUInt8(sig.length - 1) ^ 0xff, sig.length - 1);
      return {
        id: b64url(credentialId),
        rawId: b64url(credentialId),
        type: "public-key",
        response: {
          authenticatorData: b64url(authData),
          clientDataJSON: b64url(cd),
          signature: b64url(sig),
        },
        clientExtensionResults: {},
      };
    },
  };
}

// ---------- TOTP
function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of input.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
export async function totpFromUri(uri: string): Promise<string> {
  const secret = new URL(uri).searchParams.get("secret")!;
  return createOTP(base32Decode(secret)).totp();
}

// ---------- app flows
export async function signUp(made: Made, email = "ada@example.com") {
  const res = await made.app.request(
    "/api/auth/sign-up/email",
    json({ email, password: PASSWORD, name: "Ada Admin" }),
    env,
  );
  expect(res.status).toBe(200);
  const user = (made.db.user as Users).find((u) => u.email === email)!;
  return { cookie: cookieFrom(res), user };
}

/** Makes the person an Admin (legacy admin flag, which maps to the Admin access level). */
export function makeAdmin(made: Made, user: { id: string; email: string; role?: string }) {
  user.role = "admin";
  made.access.userMeta.set(user.id, { email: user.email, legacyAdmin: true });
}

export async function signIn(made: Made, email: string, password = PASSWORD) {
  return made.app.request("/api/auth/sign-in/email", json({ email, password }), env);
}

export async function api(
  made: Made,
  path: string,
  cookie: string,
  body?: unknown,
  method: "GET" | "POST" = body === undefined ? "GET" : "POST",
) {
  const init: RequestInit =
    method === "GET" ? { headers: { cookie } } : json(body ?? {}, ACCOUNTS, cookie);
  return made.app.request(path, init, env);
}

/** Enrols an authenticator app. Returns the setup link, backup codes and a fresh session cookie. */
export async function enrolTotp(made: Made, cookie: string) {
  const enable = await api(made, "/api/auth/two-factor/enable", cookie, { password: PASSWORD });
  expect(enable.status).toBe(200);
  const { totpURI, backupCodes } = (await enable.json()) as {
    totpURI: string;
    backupCodes: string[];
  };
  const verify = await api(made, "/api/auth/two-factor/verify-totp", cookie, {
    code: await totpFromUri(totpURI),
  });
  expect(verify.status).toBe(200);
  return { totpURI, backupCodes, cookie: cookieFrom(verify) || cookie };
}

/** Registers a software passkey for the signed-in person. */
export async function enrolPasskey(made: Made, cookie: string, name = "Test phone") {
  const authenticator = virtualAuthenticator();
  const optionsRes = await api(
    made,
    `/api/auth/passkey/generate-register-options?name=${encodeURIComponent(name)}`,
    cookie,
  );
  expect(optionsRes.status).toBe(200);
  const challengeCookie = cookieFrom(optionsRes);
  const options = (await optionsRes.json()) as { challenge: string };
  const res = await api(
    made,
    "/api/auth/passkey/verify-registration",
    [cookie, challengeCookie].filter(Boolean).join("; "),
    { response: authenticator.register(options), name },
  );
  return { authenticator, res };
}
