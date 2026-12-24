/** What went wrong and what to do next, for every code that can reach the error page. */
import { HELP_URL } from "./ui/document";

export interface AuthErrorCopy {
  title: string;
  body: string;
  action?: { label: string; href: string };
  secondary?: { label: string; href: string };
  showInviteRequest?: boolean;
}

const SIGN_IN = { label: "Sign in", href: "/sign-in" };
const CONTACT = { label: "Contact LifeSmart", href: HELP_URL };

/** Canonical Better Auth and LifeSmart error codes, with aliases merged in errorCopy(). */
export const AUTH_ERROR_COPY: Record<string, AuthErrorCopy> = {
  invite_required: {
    title: "You need an invitation",
    body: "LifeSmart accounts are by invitation. Ask your teacher or your LifeSmart contact to invite you, then use the link in the invitation email. If you already have an account, sign in instead.",
    action: SIGN_IN,
  },
  signup_disabled: {
    title: "You need an invitation",
    body: "New accounts cannot be created from here. Use the link in an invitation email, or sign in if you already have an account.",
    action: SIGN_IN,
  },
  new_user_signup_disabled: {
    title: "You need an invitation",
    body: "New accounts cannot be created from here. Use the link in an invitation email, or sign in if you already have an account.",
    action: SIGN_IN,
  },
  invite_invalid: {
    title: "This invitation has expired",
    body: "The link is too old, was replaced by a newer invite, or was already used. Ask whoever invited you to send a fresh invitation.",
    showInviteRequest: true,
    secondary: { label: "I already have an account", href: "/sign-in" },
  },
  invite_expired: {
    title: "This invitation has expired",
    body: "The link is too old, was replaced by a newer invite, or was already used. Ask whoever invited you to send a fresh invitation.",
    showInviteRequest: true,
    secondary: { label: "I already have an account", href: "/sign-in" },
  },
  banned_user: {
    title: "This account is disabled",
    body: "Your LifeSmart account has been switched off. Contact LifeSmart if you think this is a mistake.",
    action: CONTACT,
  },
  banned: {
    title: "This account is disabled",
    body: "Your LifeSmart account has been switched off. Contact LifeSmart if you think this is a mistake.",
    action: CONTACT,
  },
  invalid_token: {
    title: "This link has expired",
    body: "Email links work for a limited time and only once. Sign in and ask for a new one from your account page.",
    action: SIGN_IN,
  },
  token_expired: {
    title: "This link has expired",
    body: "Email links work for a limited time and only once. Sign in and ask for a new one from your account page.",
    action: SIGN_IN,
  },
  expired_token: {
    title: "This link has expired",
    body: "Email links work for a limited time and only once. Sign in and ask for a new one from your account page.",
    action: SIGN_IN,
  },
  account_not_linked: {
    title: "Sign in with your password first",
    body: "There's already a LifeSmart account with this email. Sign in with your email and password, confirm your email, then try this way again.",
    action: SIGN_IN,
  },
  social_account_already_linked: {
    title: "That Google account is already connected",
    body: "This Google account is linked to a different LifeSmart user. Sign in with the account you already use, or contact LifeSmart.",
    action: SIGN_IN,
    secondary: CONTACT,
  },
  access_denied: {
    title: "Sign-in cancelled",
    body: "You cancelled signing in. You can try again any time.",
    action: SIGN_IN,
  },
  not_found: {
    title: "Not found",
    body: "That page or person does not exist, or you do not have permission to view it.",
    action: { label: "Your account", href: "/" },
  },
  server_error: {
    title: "That didn't work",
    body: "Something went wrong at our end, and we have a record of it. Try again in a minute.",
    action: { label: "Your account", href: "/" },
    secondary: CONTACT,
  },
  user_not_found: {
    title: "No account for that email",
    body: "We could not find a LifeSmart account with those details. Check the address, or ask for an invite if you are new.",
    action: SIGN_IN,
  },
  user_already_exists: {
    title: "That email already has an account",
    body: "Sign in with that email instead of creating a new account.",
    action: SIGN_IN,
  },
  user_already_exists_use_another_email: {
    title: "That email already has an account",
    body: "Sign in with that email instead of creating a new account.",
    action: SIGN_IN,
  },
  invalid_email: {
    title: "Check that email address",
    body: "That does not look like a valid email. Try again with an address like name@school.org.",
    action: SIGN_IN,
  },
  invalid_email_or_password: {
    title: "Email and password do not match",
    body: "Check both, or reset your password if you have forgotten it.",
    action: SIGN_IN,
    secondary: { label: "Forgot your password?", href: "/forgot-password" },
  },
  invalid_password: {
    title: "That password did not work",
    body: "Try again, or reset your password from the sign-in page.",
    action: SIGN_IN,
    secondary: { label: "Forgot your password?", href: "/forgot-password" },
  },
  password_too_short: {
    title: "Password is too short",
    body: "Use at least 12 characters. A short phrase is easy to remember and hard to guess.",
    action: { label: "Create an account", href: "/sign-up" },
  },
  password_too_long: {
    title: "Password is too long",
    body: "Use a shorter password, up to a few hundred characters.",
    action: { label: "Create an account", href: "/sign-up" },
  },
  email_not_verified: {
    title: "Confirm your email first",
    body: "Open the confirmation link we sent, or ask for a new one from the check-email page.",
    action: { label: "Check your email", href: "/check-email" },
  },
  session_expired: {
    title: "Your session has ended",
    body: "Sign in again to keep going. This happens after a period of inactivity.",
    action: SIGN_IN,
  },
  failed_to_create_user: {
    title: "We could not create your account",
    body: "Please try again in a moment. If it keeps happening, contact LifeSmart.",
    action: { label: "Try again", href: "/sign-up" },
    secondary: CONTACT,
  },
  unable_to_create_user: {
    title: "We could not create your account",
    body: "Please try again in a moment. If it keeps happening, contact LifeSmart.",
    action: { label: "Try again", href: "/sign-up" },
    secondary: CONTACT,
  },
  failed_to_create_session: {
    title: "We could not start a session",
    body: "Refresh and sign in again. If it keeps happening, contact LifeSmart.",
    action: SIGN_IN,
  },
  failed_to_get_session: {
    title: "We could not read your session",
    body: "Sign in again. If this keeps happening, try another browser or contact LifeSmart.",
    action: SIGN_IN,
  },
  failed_to_get_user_info: {
    title: "Google did not return your details",
    body: "Try signing in with Google again, or use email and password instead.",
    action: SIGN_IN,
  },
  user_email_not_found: {
    title: "Google did not share an email",
    body: "Allow email access on the Google screen, or sign in with email and password.",
    action: SIGN_IN,
  },
  provider_not_found: {
    title: "That sign-in method is not available",
    body: "Use email and password, or contact LifeSmart if you expected Google sign-in.",
    action: SIGN_IN,
  },
  oauth_provider_not_found: {
    title: "That sign-in method is not available",
    body: "Use email and password, or contact LifeSmart if you expected Google sign-in.",
    action: SIGN_IN,
  },
  credential_account_not_found: {
    title: "No password on this account",
    body: "This account was created with Google. Continue with Google, or add a password from your account page after you sign in.",
    action: SIGN_IN,
  },
  account_not_found: {
    title: "That connected account was not found",
    body: "Sign in again and try the connection from your account page.",
    action: SIGN_IN,
  },
  failed_to_unlink_last_account: {
    title: "Keep at least one sign-in method",
    body: "You cannot remove the last way into this account. Add another method first.",
    action: { label: "Your account", href: "/" },
  },
  user_already_has_password: {
    title: "This account already has a password",
    body: "Sign in with your existing password, or reset it if you have forgotten it.",
    action: SIGN_IN,
  },
  email_can_not_be_updated: {
    title: "That email cannot be changed here",
    body: "Contact LifeSmart if you need a different address on this account.",
    action: CONTACT,
  },
  id_token_not_supported: {
    title: "This sign-in method is not supported",
    body: "Use the LifeSmart sign-in page instead of an ID token from another app.",
    action: SIGN_IN,
  },
  missing_or_null_origin: {
    title: "This request was blocked",
    body: "Open Accounts in the browser and try again from this site, not from a bookmarklet or another origin.",
    action: SIGN_IN,
  },
  invalid_origin: {
    title: "This request was blocked",
    body: "Open Accounts in the browser and try again from this site.",
    action: SIGN_IN,
  },
  too_many_requests: {
    title: "Too many attempts",
    body: "Wait a minute, then try again.",
    action: SIGN_IN,
  },
  invalid_callback_request: {
    title: "Sign-in did not finish",
    body: "The return from Google was incomplete. Start sign-in again from this site.",
    action: SIGN_IN,
  },
  state_mismatch: {
    title: "Sign-in did not finish",
    body: "The sign-in session did not match. Close extra tabs and try again.",
    action: SIGN_IN,
  },
  invalid_request: {
    title: "That sign-in request was not valid",
    body: "Start again from the app you were opening.",
    action: SIGN_IN,
  },
  unauthorized_client: {
    title: "This app is not allowed to sign you in",
    body: "The app is not registered for LifeSmart sign-in. Contact whoever gave you the link.",
    action: CONTACT,
  },
  unsupported_response_type: {
    title: "This app used an unsupported sign-in flow",
    body: "Ask the app team to use the LifeSmart authorization-code flow.",
    action: CONTACT,
  },
  invalid_scope: {
    title: "This app asked for access we cannot grant",
    body: "Start again from the app. If it keeps happening, contact LifeSmart.",
    action: SIGN_IN,
    secondary: CONTACT,
  },
  temporarily_unavailable: {
    title: "Sign-in is briefly unavailable",
    body: "Wait a minute and try again.",
    action: SIGN_IN,
  },
  invalid_client: {
    title: "This app is not recognised",
    body: "The app is missing or misconfigured. Contact whoever sent you here.",
    action: CONTACT,
  },
  invalid_grant: {
    title: "That sign-in code has expired",
    body: "Start sign-in again from the app. Codes only work once and for a short time.",
    action: SIGN_IN,
  },
  unsupported_grant_type: {
    title: "This app used an unsupported sign-in flow",
    body: "Ask the app team to use the LifeSmart authorization-code flow.",
    action: CONTACT,
  },
  sso_not_found: {
    title: "That way of signing in is off",
    body: "Your organisation has changed how it signs in. Sign in another way, or ask whoever looks after your organisation's account.",
    action: SIGN_IN,
  },
  sso_wrong_domain: {
    title: "That account is not at your organisation",
    body: "You signed in with an email address your organisation has not proven is its own. Try again with your work or school account.",
    action: { label: "Try again", href: "/sign-in/organisation" },
  },
  sso_staff: {
    title: "Sign in with LifeSmart",
    body: "This address belongs to someone who works at LifeSmart, so an organisation's own sign-in cannot open it.",
    action: SIGN_IN,
  },
  invalid_provider: {
    title: "Your organisation's sign-in did not work",
    body: "Its provider sent back something we could not trust. Try again, and if it keeps happening ask whoever looks after your organisation's account.",
    action: { label: "Try again", href: "/sign-in/organisation" },
  },
  invalid_saml_response: {
    title: "Your organisation's sign-in did not work",
    body: "Its provider sent back something we could not trust. Try again, and if it keeps happening ask whoever looks after your organisation's account.",
    action: { label: "Try again", href: "/sign-in/organisation" },
  },
  org_rules: {
    title: "Your organisation has its own rules",
    body: "It limits how or where you can sign in. Try your organisation's own sign-in, a passkey, or connect to its network.",
    action: SIGN_IN,
    secondary: { label: "Use your organisation's sign-in", href: "/sign-in/organisation" },
  },
  not_me: {
    title: "That device was signed out",
    body: "We've signed that device out of your LifeSmart account. If email is set up, check your inbox for a link to choose a new password.",
    action: { label: "Choose a new password", href: "/forgot-password" },
  },
};

export function knownAuthErrorCodes(): string[] {
  return Object.keys(AUTH_ERROR_COPY);
}

/** Friendly copy for /error?error=CODE (Better Auth and our own codes, any case). */
export function errorCopy(code: string): AuthErrorCopy {
  const c = code
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, "_");
  return (
    AUTH_ERROR_COPY[c] ?? {
      title: "Something went wrong",
      body: "Please try again. If it keeps happening, contact LifeSmart.",
      action: { label: "Back to sign in", href: "/sign-in" },
      secondary: CONTACT,
    }
  );
}
