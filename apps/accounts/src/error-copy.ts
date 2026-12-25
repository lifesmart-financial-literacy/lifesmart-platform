import { m, t } from "./i18n";
/** What went wrong and what to do next, for every code that can reach the error page. */
import { HELP_URL } from "./ui/document";

export interface AuthErrorCopy {
  title: string;
  body: string;
  action?: { label: string; href: string };
  secondary?: { label: string; href: string };
  showInviteRequest?: boolean;
}

const SIGN_IN = { label: m("Sign in"), href: "/sign-in" };
const CONTACT = { label: m("Contact LifeSmart"), href: HELP_URL };

/** Canonical Better Auth and LifeSmart error codes, with aliases merged in errorCopy(). */
export const AUTH_ERROR_COPY: Record<string, AuthErrorCopy> = {
  email_not_proven: {
    title: m("Use the link in your invitation"),
    body: m(
      "Microsoft could not confirm that this email address is yours. Open your invitation email and choose a password. You can connect Microsoft afterwards.",
    ),
    action: SIGN_IN,
  },
  invite_required: {
    title: m("You need an invitation"),
    body: m(
      "LifeSmart accounts are by invitation. Ask your teacher or your LifeSmart contact to invite you, then use the link in the invitation email. If you already have an account, sign in instead.",
    ),
    action: SIGN_IN,
  },
  signup_disabled: {
    title: m("You need an invitation"),
    body: m(
      "New accounts cannot be created from here. Use the link in an invitation email, or sign in if you already have an account.",
    ),
    action: SIGN_IN,
  },
  new_user_signup_disabled: {
    title: m("You need an invitation"),
    body: m(
      "New accounts cannot be created from here. Use the link in an invitation email, or sign in if you already have an account.",
    ),
    action: SIGN_IN,
  },
  invite_invalid: {
    title: m("This invitation has expired"),
    body: m(
      "The link is too old, was replaced by a newer one, or was already used. Ask whoever invited you to send another.",
    ),
    showInviteRequest: true,
    secondary: { label: m("I already have an account"), href: "/sign-in" },
  },
  link_invalid: {
    title: m("This link no longer works"),
    body: m(
      "It has run out, been used up or been turned off. Ask whoever shared it for a new one.",
    ),
    action: SIGN_IN,
  },
  invite_expired: {
    title: m("This invitation has expired"),
    body: m(
      "The link is too old, was replaced by a newer one, or was already used. Ask whoever invited you to send another.",
    ),
    showInviteRequest: true,
    secondary: { label: m("I already have an account"), href: "/sign-in" },
  },
  banned_user: {
    title: m("This account is disabled"),
    body: m(
      "Your LifeSmart account has been switched off. Contact LifeSmart if you think this is a mistake.",
    ),
    action: CONTACT,
  },
  banned: {
    title: m("This account is disabled"),
    body: m(
      "Your LifeSmart account has been switched off. Contact LifeSmart if you think this is a mistake.",
    ),
    action: CONTACT,
  },
  invalid_token: {
    title: m("This link has expired"),
    body: m(
      "Email links work for a limited time and only once. Sign in and ask for a new one from your account page.",
    ),
    action: SIGN_IN,
  },
  token_expired: {
    title: m("This link has expired"),
    body: m(
      "Email links work for a limited time and only once. Sign in and ask for a new one from your account page.",
    ),
    action: SIGN_IN,
  },
  expired_token: {
    title: m("This link has expired"),
    body: m(
      "Email links work for a limited time and only once. Sign in and ask for a new one from your account page.",
    ),
    action: SIGN_IN,
  },
  account_not_linked: {
    title: m("Sign in with your password first"),
    body: m(
      "There's already a LifeSmart account with this email. Sign in with your email and password, confirm your email, then try this way again.",
    ),
    action: SIGN_IN,
  },
  social_account_already_linked: {
    title: m("That account is already connected"),
    body: m(
      "It is linked to a different LifeSmart user. Sign in with the account you already use, or contact LifeSmart.",
    ),
    action: SIGN_IN,
    secondary: CONTACT,
  },
  access_denied: {
    title: m("Sign-in cancelled"),
    body: m("You cancelled signing in. You can try again any time."),
    action: SIGN_IN,
  },
  not_found: {
    title: m("Not found"),
    body: m("That page or person does not exist, or you do not have permission to view it."),
    action: { label: m("Your account"), href: "/" },
  },
  server_error: {
    title: m("That didn't work"),
    body: m("Something went wrong at our end, and we have a record of it. Try again in a minute."),
    action: { label: m("Your account"), href: "/" },
    secondary: CONTACT,
  },
  user_not_found: {
    title: m("No account for that email"),
    body: m(
      "We could not find a LifeSmart account with those details. Check the address, or ask for an invitation if you are new.",
    ),
    action: SIGN_IN,
  },
  user_already_exists: {
    title: m("That email already has an account"),
    body: m("Sign in with that email instead of creating a new account."),
    action: SIGN_IN,
  },
  user_already_exists_use_another_email: {
    title: m("That email already has an account"),
    body: m("Sign in with that email instead of creating a new account."),
    action: SIGN_IN,
  },
  invalid_email: {
    title: m("Check that email address"),
    body: m(
      "That does not look like a valid email. Try again with an address like name@school.org.",
    ),
    action: SIGN_IN,
  },
  invalid_email_or_password: {
    title: m("Email and password do not match"),
    body: m("Check both, or reset your password if you have forgotten it."),
    action: SIGN_IN,
    secondary: { label: m("Forgot your password?"), href: "/forgot-password" },
  },
  invalid_password: {
    title: m("That password did not work"),
    body: m("Try again, or reset your password from the sign-in page."),
    action: SIGN_IN,
    secondary: { label: m("Forgot your password?"), href: "/forgot-password" },
  },
  password_too_short: {
    title: m("Password is too short"),
    body: m("Use at least 12 characters. A short phrase is easy to remember and hard to guess."),
    action: { label: m("Create an account"), href: "/sign-up" },
  },
  password_too_long: {
    title: m("Password is too long"),
    body: m("Use a shorter password, up to a few hundred characters."),
    action: { label: m("Create an account"), href: "/sign-up" },
  },
  email_not_verified: {
    title: m("Confirm your email first"),
    body: m("Open the confirmation link we sent, or ask for a new one from the check-email page."),
    action: { label: m("Check your email"), href: "/check-email" },
  },
  session_expired: {
    title: m("You have been signed out"),
    body: m("Sign in again to keep going. This happens after a period of inactivity."),
    action: SIGN_IN,
  },
  failed_to_create_user: {
    title: m("We could not create your account"),
    body: m("Please try again in a moment. If it keeps happening, contact LifeSmart."),
    action: { label: m("Try again"), href: "/sign-up" },
    secondary: CONTACT,
  },
  unable_to_create_user: {
    title: m("We could not create your account"),
    body: m("Please try again in a moment. If it keeps happening, contact LifeSmart."),
    action: { label: m("Try again"), href: "/sign-up" },
    secondary: CONTACT,
  },
  failed_to_create_session: {
    title: m("We could not sign you in"),
    body: m("Refresh and sign in again. If it keeps happening, contact LifeSmart."),
    action: SIGN_IN,
  },
  failed_to_get_session: {
    title: m("We could not tell if you are signed in"),
    body: m("Sign in again. If this keeps happening, try another browser or contact LifeSmart."),
    action: SIGN_IN,
  },
  failed_to_get_user_info: {
    title: m("We did not get your details"),
    body: m("Try again, or use email and password instead."),
    action: SIGN_IN,
  },
  user_email_not_found: {
    title: m("We did not get your email address"),
    body: m(
      "Allow email access on the Google or Microsoft screen, or sign in with email and password.",
    ),
    action: SIGN_IN,
  },
  provider_not_found: {
    title: m("That sign-in method is not available"),
    body: m("Use email and password, or contact LifeSmart if you expected this to work."),
    action: SIGN_IN,
  },
  oauth_provider_not_found: {
    title: m("That sign-in method is not available"),
    body: m("Use email and password, or contact LifeSmart if you expected this to work."),
    action: SIGN_IN,
  },
  credential_account_not_found: {
    title: m("No password on this account"),
    body: m(
      "This account was created with Google. Continue with Google, or add a password from your account page after you sign in.",
    ),
    action: SIGN_IN,
  },
  account_not_found: {
    title: m("That connected account was not found"),
    body: m("Sign in again and try the connection from your account page."),
    action: SIGN_IN,
  },
  failed_to_unlink_last_account: {
    title: m("Keep at least one sign-in method"),
    body: m("You cannot remove the last way into this account. Add another method first."),
    action: { label: m("Your account"), href: "/" },
  },
  user_already_has_password: {
    title: m("This account already has a password"),
    body: m("Sign in with your existing password, or reset it if you have forgotten it."),
    action: SIGN_IN,
  },
  email_can_not_be_updated: {
    title: m("That email cannot be changed here"),
    body: m("Contact LifeSmart if you need a different address on this account."),
    action: CONTACT,
  },
  id_token_not_supported: {
    title: m("This sign-in method is not supported"),
    body: m("Use the LifeSmart sign-in page instead."),
    action: SIGN_IN,
  },
  missing_or_null_origin: {
    title: m("This request was blocked"),
    body: m("Go to the LifeSmart sign-in page and start again from there."),
    action: SIGN_IN,
  },
  invalid_origin: {
    title: m("This request was blocked"),
    body: m("Go to the LifeSmart sign-in page and start again from there."),
    action: SIGN_IN,
  },
  too_many_requests: {
    title: m("Too many attempts"),
    body: m("Wait a minute, then try again."),
    action: SIGN_IN,
  },
  invalid_callback_request: {
    title: m("Sign-in did not finish"),
    body: m("The return from the other site was incomplete. Start sign-in again from this site."),
    action: SIGN_IN,
  },
  state_mismatch: {
    title: m("Sign-in did not finish"),
    body: m("You may have more than one sign-in page open. Close the others and try again."),
    action: SIGN_IN,
  },
  invalid_request: {
    title: m("That sign-in request was not valid"),
    body: m("Start again from the app you were opening."),
    action: SIGN_IN,
  },
  unauthorized_client: {
    title: m("This app is not allowed to sign you in"),
    body: m(
      "It has not been connected to LifeSmart. Tell whoever gave you the link, or contact LifeSmart.",
    ),
    action: CONTACT,
  },
  unsupported_response_type: {
    title: m("This app could not sign you in"),
    body: m(
      "The app is set up in a way we cannot use. Tell whoever runs it, or contact LifeSmart.",
    ),
    action: CONTACT,
  },
  invalid_scope: {
    title: m("This app asked for access we cannot grant"),
    body: m("Start again from the app. If it keeps happening, contact LifeSmart."),
    action: SIGN_IN,
    secondary: CONTACT,
  },
  temporarily_unavailable: {
    title: m("Sign-in is briefly unavailable"),
    body: m("Wait a minute and try again."),
    action: SIGN_IN,
  },
  invalid_client: {
    title: m("This app is not recognised"),
    body: m(
      "We do not know this app, or it is not set up properly. Tell whoever sent you here, or contact LifeSmart.",
    ),
    action: CONTACT,
  },
  invalid_grant: {
    title: m("That sign-in code has expired"),
    body: m("Start sign-in again from the app. Codes only work once and for a short time."),
    action: SIGN_IN,
  },
  unsupported_grant_type: {
    title: m("This app could not sign you in"),
    body: m(
      "The app is set up in a way we cannot use. Tell whoever runs it, or contact LifeSmart.",
    ),
    action: CONTACT,
  },
  sso_not_found: {
    title: m("That way of signing in is off"),
    body: m(
      "Your organisation has changed how it signs in. Sign in another way, or ask whoever looks after your organisation's account.",
    ),
    action: SIGN_IN,
  },
  sso_wrong_domain: {
    title: m("That account is not at your organisation"),
    body: m(
      "You signed in with an email address your organisation has not proven is its own. Try again with your work or school account.",
    ),
    action: { label: m("Try again"), href: "/sign-in/organisation" },
  },
  sso_staff: {
    title: m("Sign in with LifeSmart"),
    body: m(
      "This address belongs to someone who works at LifeSmart, so an organisation's own sign-in cannot open it.",
    ),
    action: SIGN_IN,
  },
  invalid_provider: {
    title: m("Your organisation's sign-in did not work"),
    body: m(
      "Its provider sent back something we could not trust. Try again, and if it keeps happening ask whoever looks after your organisation's account.",
    ),
    action: { label: m("Try again"), href: "/sign-in/organisation" },
  },
  invalid_saml_response: {
    title: m("Your organisation's sign-in did not work"),
    body: m(
      "Its provider sent back something we could not trust. Try again, and if it keeps happening ask whoever looks after your organisation's account.",
    ),
    action: { label: m("Try again"), href: "/sign-in/organisation" },
  },
  org_rules: {
    title: m("Your organisation has its own rules"),
    body: m(
      "It limits how or where you can sign in. Try your organisation's own sign-in, a passkey, or connect to its network.",
    ),
    action: SIGN_IN,
    secondary: { label: m("Use your organisation's sign-in"), href: "/sign-in/organisation" },
  },
  not_me: {
    title: m("That device was signed out"),
    body: m(
      "We've signed that device out of your LifeSmart account. If email is set up, check your inbox for a link to choose a new password.",
    ),
    action: { label: m("Choose a new password"), href: "/forgot-password" },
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
  const found: AuthErrorCopy = AUTH_ERROR_COPY[c] ?? {
    title: m("Something went wrong"),
    body: m("Please try again. If it keeps happening, contact LifeSmart."),
    action: { label: m("Back to sign in"), href: "/sign-in" },
    secondary: CONTACT,
  };
  const link = (to?: { label: string; href: string }) => to && { ...to, label: t(to.label) };
  return {
    ...found,
    title: t(found.title),
    body: t(found.body),
    action: link(found.action),
    secondary: link(found.secondary),
  };
}
