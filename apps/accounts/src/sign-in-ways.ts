import type { Env } from "./env";
import { emailEnabled } from "./email";

/** Companies whose accounts people can sign in with. Each is hidden until its secrets are set. */
export type SocialProvider = "google" | "microsoft";
export const SOCIAL_NAMES: Record<SocialProvider, string> = {
  google: "Google",
  microsoft: "Microsoft",
};
export const isSocial = (id: unknown): id is SocialProvider =>
  id === "google" || id === "microsoft";

/** Which optional ways to sign in this environment is set up for. */
export const waysOn = (env: Env) => ({
  google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  microsoft: Boolean(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET),
  code: emailEnabled(env),
});

export const EMAIL_CODE_PATH = "/sign-in/email-otp";
export const SEND_CODE_PATH = "/email-otp/send-verification-otp";
export const EMAIL_CODE_MINUTES = 10;

/** The rest of the emailed-code plugin. We have our own way to do each of these. */
export const CODE_DISABLED_PATHS = [
  "/email-otp/check-verification-otp",
  "/email-otp/verify-email",
  "/email-otp/request-password-reset",
  "/forget-password/email-otp",
  "/email-otp/reset-password",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
];

/** Which company a request came back from. The path alone says "/callback/:id". */
export function socialOf(ctx?: { params?: unknown; body?: unknown } | null): SocialProvider | null {
  const id = (ctx?.params as { id?: unknown } | undefined)?.id;
  const provider = (ctx?.body as { provider?: unknown } | undefined)?.provider;
  return isSocial(id) ? id : isSocial(provider) ? provider : null;
}

type MicrosoftClaims = { xms_edov?: unknown };

/**
 * Any Microsoft customer can put any address on an account, so an address only counts as proven
 * when Microsoft says its owner's domain is. Without that nothing is joined by email alone.
 */
export const microsoftProvider = (env: Env) => ({
  clientId: env.MICROSOFT_CLIENT_ID!,
  clientSecret: env.MICROSOFT_CLIENT_SECRET!,
  // Only who they are: no files, no calendar, no picture.
  disableDefaultScope: true,
  disableProfilePhoto: true,
  scope: ["openid", "profile", "email"],
  // School computers are shared, so always ask which account.
  prompt: "select_account" as const,
  mapProfileToUser: (profile: object) => {
    const proven = (profile as MicrosoftClaims).xms_edov;
    return proven === true || proven === 1 || proven === "1" || proven === "true"
      ? { emailVerified: true }
      : {};
  },
});
