import { waysOn } from "../sign-in-ways";
import { t } from "../i18n";
import { emailEnabled } from "../email";
import type { Env } from "../env";
import type { AuthContext } from "../mfa";
import { TRUST_DAYS, trustedDevices } from "../mfa";
import type { Sql } from "../db";
import type { Viewer } from "../viewer";
import type { PendingEmailChange } from "./email-change";
import { pendingEmailChange } from "./email-change";
import type { PasskeyInfo } from "./passkeys";
import { listPasskeys } from "./passkeys";
import { openRecovery, recoveryContact } from "./recovery";

export { TRUST_DAYS };

/** Everything the security pages and the home page's health card need to know. */
export interface SecurityState {
  password: boolean;
  google: boolean;
  googleAvailable: boolean;
  microsoft: boolean;
  microsoftAvailable: boolean;
  passkeys: PasskeyInfo[];
  totp: boolean;
  backupCodesLeft: number | null;
  trusted: { id: string; expiresAt: string }[];
  /** The role asks for a second step every time, so no browser can be trusted. */
  trustAllowed: boolean;
  recovery: { email: string; verified: boolean } | null;
  recoveryOpen: { readyAt: string } | null;
  emailChange: PendingEmailChange | null;
  mail: boolean;
}

export async function loadSecurity(env: Env, sql: Sql, viewer: Viewer): Promise<SecurityState> {
  const { auth, id } = viewer;
  const ctx = await auth.$context;
  const [accounts, passkeys, trusted, recovery, recoveryOpen, emailChange, codes] =
    await Promise.all([
      ctx.internalAdapter.findAccounts(id),
      listPasskeys(auth, sql, id),
      trustedDevices(ctx as AuthContext, id),
      recoveryContact(sql, id),
      openRecovery(sql, id),
      pendingEmailChange(sql, id),
      viewer.twoFactorEnabled
        ? auth.api
            .viewBackupCodes({ body: { userId: id } })
            .then((r) => r.backupCodes.length)
            .catch(() => null)
        : null,
    ]);
  return {
    password: accounts.some((a) => a.providerId === "credential" && a.password),
    google: accounts.some((a) => a.providerId === "google"),
    googleAvailable: waysOn(env).google,
    microsoft: accounts.some((a) => a.providerId === "microsoft"),
    microsoftAvailable: waysOn(env).microsoft,
    passkeys,
    totp: viewer.twoFactorEnabled,
    backupCodesLeft: codes,
    trusted: trusted.map((t) => ({ id: t.id, expiresAt: new Date(t.expiresAt).toISOString() })),
    trustAllowed: !viewer.mfa.required,
    recovery,
    recoveryOpen,
    emailChange,
    mail: emailEnabled(env),
  };
}

/** How many separate ways someone has set up to get in. */
export const waysIn = (s: SecurityState) =>
  [s.password, s.google, s.microsoft, s.passkeys.length > 0].filter(Boolean).length;

export interface HealthItem {
  ok: boolean;
  title: string;
  text: string;
  href: string;
}

/** The few things worth doing, most important first. */
export function securityHealth(viewer: Viewer, s: SecurityState): HealthItem[] {
  const strong = s.passkeys.length > 0 || s.totp;
  const routes = waysIn(s);
  const recoverable = Boolean(s.recovery?.verified) || routes > 1 || s.passkeys.length > 1;
  return [
    {
      ok: strong,
      title: strong ? t("Strong sign-in is on") : t("Add a passkey or a second step"),
      text: strong
        ? [
            s.passkeys.length
              ? `${s.passkeys.length} passkey${s.passkeys.length === 1 ? "" : "s"}`
              : "",
            s.totp ? "authenticator app" : "",
          ]
            .filter(Boolean)
            .join(" and ")
        : t("A stolen password would be enough to get in."),
      href: "/security/two-step",
    },
    {
      ok: viewer.emailVerified,
      title: viewer.emailVerified ? t("Email confirmed") : t("Confirm your email"),
      text: viewer.emailVerified ? viewer.email : t("We need it to help you back in."),
      href: "/security/sign-in",
    },
    {
      ok: recoverable,
      title: recoverable ? t("You have a way back in") : t("Add another way back in"),
      text: recoverable
        ? t("More than one way to reach your account.")
        : t("If you lost your only sign-in method, you could be locked out."),
      href: "/security/sign-in#recovery",
    },
  ];
}
