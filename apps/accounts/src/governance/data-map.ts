/**
 * Every table: what it holds about people, how long that is kept, and what happens to it when
 * somebody's account is deleted. A test fails when a table is missing here, when the database does
 * not do what `erase` says, and when docs/data-protection/retention.md is out of date.
 */

/** Fixed periods, in days. The nightly job uses these numbers, so the documents cannot drift. */
export const KEEP = {
  invites: 365,
  securityActivity: 365,
  emailChanges: 365,
  recoveryRequests: 365,
  requests: 730,
  accessReviews: 1095,
  support: 365,
  supportSessions: 365,
  directoryRuns: 90,
  directoryLeavers: 365,
  policyAcceptances: 2190,
  signInAttempts: 92,
  signInDetails: 30,
  notices: 365,
  backups: 365,
  alerts: 365,
  keyUse: 30,
  jobRuns: 30,
  mcpRequests: 30,
  mcpTokens: 90,
  stripeEvents: 90,
} as const;

export type Erase =
  /** Goes with the account: the database does it. */
  | "with account"
  /** Deleted by `eraseTraces`, because it only knows them by address or by a loose id. */
  | "deleted"
  /** The row stays without the person in it. */
  | "made anonymous"
  /** Stays as it is. `why` says so in the documents. */
  | "kept"
  /** Nothing about a person here. */
  | "none";

export interface Held {
  holds: string;
  keep: string;
  erase: Erase;
  /** Where it is in the file a person can download. */
  file?: string;
  /** Why it is kept after deletion, or why it is not in the file. */
  why?: string;
}

const days = (n: number) =>
  n % 365 === 0 ? `${n / 365} year${n === 365 ? "" : "s"}` : `${n} days`;
const ACCOUNT = "Until the account is deleted";
const ORG = "Until the organisation is deleted";
const SETTING = "While it is in use";
const SECRET = "Security keys and codes are left out, because a copy would be a way in";

const nothing = (holds: string, keep = SETTING): Held => ({ holds, keep, erase: "none" });
const own = (holds: string, file: string | undefined, keep = ACCOUNT, why?: string): Held => ({
  holds,
  keep,
  erase: "with account",
  file,
  why,
});
const secret = (holds: string, keep = ACCOUNT) => own(holds, undefined, keep, SECRET);

export const DATA: { area: string; purpose: string; tables: Record<string, Held> }[] = [
  {
    area: "Account",
    purpose: "Knowing who somebody is, and showing them their account.",
    tables: {
      user: own("Name, email, picture, job title, time zone, email choices", "account"),
      user_setting: own("Text size, contrast, motion, language and accent colour", "display"),
      onboarding_progress: own("Which first steps are done", "firstSteps"),
      saved_view: own("Searches they saved in Admin", "savedSearches"),
      account_deletion: own(
        "That they asked to delete the account, and when it goes",
        "deletion",
        "7 days",
      ),
      data_copy_link: secret("Links to a copy of their data", "1 day"),
      user_lifecycle: own("Leaving date and reason", "leaving"),
      email_change: own(
        "Old and new address of an email change",
        "emailChanges",
        days(KEEP.emailChanges),
      ),
      invite: {
        holds: "Name, email and job title on an invitation",
        keep: `${days(KEEP.invites)} after it is used, withdrawn or runs out`,
        erase: "deleted",
        file: "invitations",
      },
      invite_link: own(
        "Links they made for a group to join an organisation",
        undefined,
        `${days(KEEP.invites)} after it is used, withdrawn or runs out`,
        "It holds nothing about them but that they made it",
      ),
      invite_template: nothing("Saved answers for the invitation form"),
      invite_role: nothing("Roles an invitation gives", "As long as the invitation"),
      firebase_link: own("Their id in LifeSmart Home", "homeAccount"),
    },
  },
  {
    area: "Signing in",
    purpose: "Letting the right person in, and keeping others out.",
    tables: {
      account: own("How they sign in, and a scrambled password", "signInMethods"),
      passkey: own("Passkeys: name, kind and public key", "passkeys"),
      two_factor: secret("The key of their authenticator app, encrypted"),
      session: own(
        "Devices signed in: browser, IP address, town and country",
        "devices",
        "Set in Admin, System. 30 days after it ends unless changed",
      ),
      session_auth: secret("How you proved it was you each time", "Until you are signed out"),
      step_up: secret("When they last proved who they are", "Until you are signed out"),
      step_up_challenge: secret("A code being typed", "Minutes"),
      mfa_grace: own("When two-step sign-in was first asked for", "twoStepAskedAt"),
      verification: {
        holds: "Links and codes sent by email",
        keep: "Set in Admin, System. 7 days after it runs out unless changed",
        erase: "deleted",
        why: SECRET,
      },
      sign_in_attempt: {
        holds: "Each try: address typed, scrambled IP address, country, device",
        keep: `${days(KEEP.signInAttempts)}. Address, IP address and device go after ${KEEP.signInDetails} days`,
        erase: "deleted",
        file: "signInAttempts",
      },
      recovery_contact: own("Somebody who can help them back in", "recoveryContact"),
      recovery_request: own(
        "Requests to get back in",
        "recoveryRequests",
        days(KEEP.recoveryRequests),
      ),
      emergency_account: own(
        "That this is a break-glass account",
        undefined,
        ACCOUNT,
        "Staff only",
      ),
      admin_presence: secret("When Admin was last used", "Until you are signed out"),
      jwks: nothing("Keys that sign tokens"),
      rate_counter: nothing("Counts of requests, from scrambled addresses", "2 days"),
    },
  },
  {
    area: "Apps",
    purpose: "Signing people in to LifeSmart apps with one account.",
    tables: {
      oauth_consent: own("Which apps they agreed to", "connectedApps"),
      oauth_access_token: secret("Keys apps hold for them", "7 days after it runs out"),
      oauth_refresh_token: secret("Keys apps hold for them", "7 days after it runs out"),
      oauth_client: nothing("The apps themselves"),
      oauth_client_assertion: nothing("Used one-time proofs from apps", "7 days"),
      oauth_client_resource: nothing("What each app may ask for"),
      oauth_resource: nothing("What apps can ask for"),
    },
  },
  {
    area: "Access",
    purpose: "Deciding what somebody may see and do.",
    tables: {
      user_role: own("Their access level and roles", "roles"),
      permission_override: own("Exceptions to their role", "exceptions"),
      access_request: own(
        "Apps they asked for, and the answer",
        "accessRequests",
        `${days(KEEP.requests)} after it is answered`,
      ),
      access_review: nothing("Dates of access reviews", days(KEEP.accessReviews)),
      access_review_item: {
        holds: "Name, email and level of people with strong access",
        keep: days(KEEP.accessReviews),
        erase: "made anonymous",
        why: "Staff only",
      },
      role: nothing("Roles"),
      role_permission: nothing("What each role allows"),
      allowed_domain: nothing("Email domains that may sign up"),
    },
  },
  {
    area: "Organisations",
    purpose: "Running a school's or business's account. The organisation decides who is in it.",
    tables: {
      organisation: {
        holds: "Name, settings, and the people it asked us to contact",
        keep: ORG,
        erase: "kept",
        why: "The organisation chooses its contacts, and can change them at any time",
      },
      organisation_member: own("Which organisations they are in, and their role", "organisations"),
      organisation_group_member: own("Their classes, departments and groups", "groups"),
      organisation_tool_access: own("Tools shared with them", "tools"),
      user_org_context: own("Which organisation they are working in", "workingIn"),
      directory_person: {
        holds: "Name and email from the school's own system",
        keep: `Until the school removes them, then ${days(KEEP.directoryLeavers)}`,
        erase: "kept",
        file: "directory",
        why: "It is the school's list, and we follow it. Removing it here would only bring it back. Rows the school has closed are deleted",
      },
      directory_group: nothing("Groups in the school's own system", ORG),
      directory_group_person: nothing("Who is in those groups", ORG),
      directory_run: {
        holds: "What each update from the school's system changed",
        keep: days(KEEP.directoryRuns),
        erase: "kept",
        why: `Gone within ${KEEP.directoryRuns} days, and part of the school's record until then`,
      },
      organisation_request: {
        holds: "Seats and tools asked for, and by whom",
        keep: `${days(KEEP.requests)} after it is answered`,
        erase: "made anonymous",
        file: "organisationRequests",
      },
      organisation_support_session: own(
        "Times LifeSmart staff opened a customer's organisation",
        undefined,
        days(KEEP.supportSessions),
        "Staff only",
      ),
      organisation_connection: nothing("Settings of the school's own sign-in", ORG),
      organisation_directory: nothing("Settings of the school's own system", ORG),
      organisation_domain: nothing("Email domains", ORG),
      billing_plan: nothing("Plans on offer"),
      billing_customer: nothing("The organisation's number in Stripe", ORG),
      billing_subscription: nothing("What the organisation pays for", ORG),
      billing_invoice: nothing("The organisation's invoices. Stripe keeps the originals", ORG),
      stripe_event: nothing(
        "Which messages from Stripe have been dealt with",
        days(KEEP.stripeEvents),
      ),
      organisation_entitlement: nothing("Which tools they have", ORG),
      organisation_group: nothing("Names of groups", ORG),
      organisation_logo: nothing("Logo", ORG),
    },
  },
  {
    area: "Help and email",
    purpose: "Answering questions, and sending the emails an account needs.",
    tables: {
      support_request: {
        holds: "Messages to support",
        keep: `${days(KEEP.support)} after it is closed`,
        erase: "deleted",
        file: "supportRequests",
      },
      staff_note: {
        holds: "Notes staff wrote about an account",
        keep: ACCOUNT,
        erase: "deleted",
        why: "Can be about other people too, so a person checks it before it is sent",
      },
      entity_tag: {
        holds: "Labels staff put on an account",
        keep: ACCOUNT,
        erase: "deleted",
        why: "Sent with the notes, once checked",
      },
      email_log: {
        holds: "Address, subject and whether each email arrived",
        keep: "Set in Admin, Settings. 180 days unless changed",
        erase: "deleted",
        file: "emailsSent",
      },
      email_suppression: {
        holds: "Addresses we must not write to",
        keep: "Until somebody removes it",
        erase: "kept",
        why: "Without it we would write to them again",
      },
      email_wording: nothing("The words of our emails"),
      notice: nothing("Notices shown at the top of pages", `${days(KEEP.notices)} after it ends`),
      sent_alert: {
        holds: "Which reminders were sent, so none is sent twice",
        keep: days(KEEP.alerts),
        erase: "deleted",
        why: "An internal marker",
      },
    },
  },
  {
    area: "Records",
    purpose: "Showing what happened, and that rules were followed.",
    tables: {
      security_event: own(
        "Changes to their account: what, when, device and town",
        "securityActivity",
        days(KEEP.securityActivity),
      ),
      audit_log: {
        holds: "What staff and organisation admins did, and to whom",
        keep: "Set in Admin, Settings. 365 days unless changed",
        erase: "kept",
        file: "actionsYouTook",
        why: "It is evidence, sealed so that nobody can change it, and it goes when its time is up",
      },
      audit_chain: nothing("The seal on the audit log"),
      audit_checkpoint: nothing("The seal on the audit log"),
      audit_copy: nothing("How far the audit log has been copied"),
      policy_version: nothing("Our policies"),
      policy_acceptance: {
        holds: "Who agreed to which policy, and when",
        keep: `Until the account is deleted, then ${days(KEEP.policyAcceptances)} from the date they agreed`,
        erase: "kept",
        file: "policies",
        why: "Proof of an agreement. Only an id is left, which no longer leads to anybody",
      },
      analytics_choice: own("When they allowed or refused analytics", "analyticsChoices"),
      view_as: own(
        "Staff looking at an account to help",
        undefined,
        "Minutes",
        "Also in the audit log",
      ),
      key_audit: nothing("Changes to API keys, by staff", "As long as the audit log"),
      analytics_event: nothing(
        "Anonymous counts of pages and buttons, if the visitor agreed",
        "Set in Admin, System",
      ),
    },
  },
  {
    area: "Running the service",
    purpose: "Nothing here is about a customer.",
    tables: {
      mcp_token: nothing(
        "Tokens and encrypted copies for the developer tools",
        `${days(KEEP.mcpTokens)} after they end`,
      ),
      mcp_request: nothing("Requests made with the developer tools", days(KEEP.mcpRequests)),
      api_keys: nothing("Keys of our apps"),
      api_key_use: nothing("Use of those keys", days(KEEP.keyUse)),
      webhook_endpoint: nothing("Where apps are told about changes"),
      webhook_event: nothing("What changed, by id only", "30 days"),
      webhook_delivery: nothing("Whether apps were told", "30 days"),
      job_run: nothing("Nightly jobs", days(KEEP.jobRuns)),
      job_state: nothing("Nightly jobs"),
      backup_run: nothing("Backups made", days(KEEP.backups)),
      feature_flag: nothing("Features being tried"),
      platform_setting: nothing("Settings"),
      log_settings: nothing("Settings"),
      onboarding_settings: nothing("Settings"),
      schema_migrations: nothing("Versions of the database"),
    },
  },
];

export const TABLES = new Map(DATA.flatMap((part) => Object.entries(part.tables)));

/** Companies that handle this data for us. */
export const SUBPROCESSORS = [
  {
    name: "Cloudflare",
    does: "Runs the service and protects it from attack",
    data: "Everything, while it is being used",
    where: "Closest data centre to the visitor",
  },
  {
    name: "Neon",
    does: "Keeps the database",
    data: "Everything in the list above",
    where: "London",
  },
  {
    name: "Resend",
    does: "Sends our emails",
    data: "Name, email address and the email itself",
    where: "To be confirmed",
  },
  {
    name: "Google",
    does: "Signs people in who choose Google, and Firebase signs them in to LifeSmart Home",
    data: "Name, email address and picture, only for those people",
    where: "To be confirmed",
  },
  {
    name: "Microsoft",
    does: "Signs people in who choose Microsoft",
    data: "Name and email address, only for those people",
    where: "To be confirmed",
  },
  {
    name: "Stripe",
    does: "Takes payments, for organisations that pay through their account",
    data: "Organisation name, billing email address, and the card or bank details given to Stripe",
    where: "To be confirmed",
  },
] as const;
