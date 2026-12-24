/** Passkeys with plain browser APIs, so the CSP needs no third-party script. */
import type { ApiResult } from "./api";
import { api } from "./api";

type Json = Record<string, unknown>;

const toBuffer = (value: unknown): ArrayBuffer => {
  const b64 = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer;
};
const fromBuffer = (buffer: ArrayBuffer): string =>
  btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const withIds = (list: unknown) =>
  ((list as { id: string }[] | undefined) ?? []).map((c) => ({ ...c, id: toBuffer(c.id) }));

export const passkeysSupported = () =>
  typeof window.PublicKeyCredential === "function" && Boolean(navigator.credentials?.create);

/** The person closed the browser's own sheet. Not an error worth shouting about. */
export const wasCancelled = (error: unknown) =>
  error instanceof DOMException && ["NotAllowedError", "AbortError"].includes(error.name);

function common(cred: PublicKeyCredential): Json {
  return {
    id: cred.id,
    rawId: fromBuffer(cred.rawId),
    type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    clientExtensionResults: cred.getClientExtensionResults(),
  };
}

export async function createPasskey(name: string): Promise<ApiResult> {
  const options = await api<Json>(
    `/api/auth/passkey/generate-register-options?name=${encodeURIComponent(name)}`,
  );
  if (!options.ok) return options;
  const o = options.data;
  const cred = (await navigator.credentials.create({
    publicKey: {
      ...o,
      challenge: toBuffer(o.challenge),
      user: { ...(o.user as Json), id: toBuffer((o.user as Json).id) },
      excludeCredentials: withIds(o.excludeCredentials),
    } as unknown as PublicKeyCredentialCreationOptions,
  })) as PublicKeyCredential;
  const r = cred.response as AuthenticatorAttestationResponse;
  return api("/api/auth/passkey/verify-registration", {
    body: {
      name,
      response: {
        ...common(cred),
        response: {
          clientDataJSON: fromBuffer(r.clientDataJSON),
          attestationObject: fromBuffer(r.attestationObject),
          transports: r.getTransports?.() ?? [],
        },
      },
    },
  });
}

/** Asks for a passkey and posts the proof to `verifyPath`. */
export async function usePasskey(
  verifyPath: string,
  extra: Json = {},
  opts: { conditional?: boolean; signal?: AbortSignal; optionsPath?: string } = {},
): Promise<ApiResult> {
  const options = opts.optionsPath
    ? await api<Json>(opts.optionsPath, { method: "POST", body: {} })
    : await api<Json>("/api/auth/passkey/generate-authenticate-options");
  if (!options.ok) return options;
  const o = options.data;
  const cred = (await navigator.credentials.get({
    publicKey: {
      ...o,
      challenge: toBuffer(o.challenge),
      allowCredentials: withIds(o.allowCredentials),
    } as unknown as PublicKeyCredentialRequestOptions,
    signal: opts.signal,
    ...(opts.conditional ? { mediation: "conditional" as const } : {}),
  })) as PublicKeyCredential;
  const r = cred.response as AuthenticatorAssertionResponse;
  return api(verifyPath, {
    body: {
      ...extra,
      response: {
        ...common(cred),
        response: {
          authenticatorData: fromBuffer(r.authenticatorData),
          clientDataJSON: fromBuffer(r.clientDataJSON),
          signature: fromBuffer(r.signature),
          userHandle: r.userHandle ? fromBuffer(r.userHandle) : undefined,
        },
      },
    },
  });
}
