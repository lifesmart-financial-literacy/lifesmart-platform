import { m, t } from "./i18n";
import type { AnswerAt, BodyAt, Method, PathFor } from "../src/contracts";

/** Every call to our own JSON endpoints. Failures come back as values, never as exceptions. */
export interface ApiResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T & { error?: string; code?: string; message?: string; field?: string };
}

const OFFLINE = m("You seem to be offline. Check your connection and try again.");

export async function api<T = Record<string, unknown>>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string>; raw?: Blob } = {},
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, {
      method: init.method ?? (init.body || init.raw ? "POST" : "GET"),
      credentials: "include",
      headers: {
        accept: "application/json",
        ...(init.raw
          ? { "content-type": init.raw.type }
          : init.body
            ? { "content-type": "application/json" }
            : {}),
        ...init.headers,
      },
      body: init.raw ?? (init.body ? JSON.stringify(init.body) : undefined),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data: data ?? {} };
  } catch {
    return {
      ok: false,
      status: 0,
      data: { error: "OFFLINE", message: OFFLINE } as ApiResult<T>["data"],
    };
  }
}

/** For endpoints in src/contracts.ts: the path, the body and the answer are all checked. */
export function call<M extends Method, P extends PathFor<M>>(
  method: M,
  path: P,
  ...[body]: BodyAt<P, M> extends undefined ? [] : [body: BodyAt<P, M>]
): Promise<ApiResult<AnswerAt<P, M>>> {
  return api<AnswerAt<P, M>>(path, { method, body });
}

/** What went wrong and what to do about it, for codes whose server message is written for programs. */
const COPY: Record<string, string> = {
  INVALID_PASSWORD: m("That is not your current password."),
  INVALID_EMAIL_OR_PASSWORD: m("That email and password do not match."),
  PASSWORD_TOO_SHORT: m("Use at least 12 characters."),
  PASSWORD_COMPROMISED: m(
    "That password has been leaked from another site, so it is easy to guess. Use three or more words that do not belong together, such as “teapot gravel sunny”. Pick your own words, not these.",
  ),
  USER_ALREADY_EXISTS: m("That email already has an account. Sign in instead."),
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: m("That email already has an account. Sign in instead."),
  INVITE_REQUIRED: m(
    "LifeSmart accounts are by invitation. Use the link in your invitation email, or ask for an invitation.",
  ),
  INVITE_INVALID: m("This invitation has expired or was already used. Ask for a new one."),
  BANNED_USER: m(
    "This account has been disabled. Contact LifeSmart if you think this is a mistake.",
  ),
  INVALID_CODE: m("That code did not work. Check it and try again."),
  INVALID_BACKUP_CODE: m("That backup code did not work. Each one works only once."),
  INVALID_TWO_FACTOR_COOKIE: m("That took too long. Go back and sign in again."),
  FORBIDDEN_ORIGIN: m("This page is out of date. Refresh it and try again."),
};

export function messageFor(result: ApiResult): string {
  const { status, data } = result;
  const code = (data.code ?? data.error ?? "").toUpperCase();
  if (COPY[code]) return t(COPY[code]);
  if (data.message) return data.message;
  if (status === 429) return t("Too many attempts. Wait a minute and try again.");
  if (status === 401) return t("You have been signed out. Sign in again to carry on.");
  if (status === 403) return t("You do not have permission to do that.");
  return t("That did not work. Please try again.");
}
