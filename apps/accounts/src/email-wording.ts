import { m } from "./i18n";
import type { EmailTemplate, Mail } from "./email";

/**
 * The words in every email LifeSmart sends. {{names}} in double braces are filled in when it is
 * sent. Staff can change the wording at /admin/templates; what is here is the starting point and
 * what "Use the original" goes back to.
 */
export interface Wording {
  subject: string;
  heading: string;
  body: string;
  button: string;
}
interface Entry extends Wording {
  template: EmailTemplate;
  title: string;
  when: string;
  sample: Record<string, string>;
}

const entry = <T extends Record<string, Entry>>(entries: T) => entries;

export const WORDINGS = entry({
  verification: {
    template: "verification",
    title: "Confirm your email",
    when: "Someone signs up",
    subject: "Confirm your LifeSmart email",
    heading: "Confirm your email",
    body: "Confirm this is your email address so you can use your LifeSmart account across every LifeSmart tool.",
    button: "Confirm email",
    sample: {},
  },
  password_reset: {
    template: "password_reset",
    title: "Reset your password",
    when: "Someone asks for a new password",
    subject: "Reset your LifeSmart password",
    heading: "Reset your password",
    body: "Someone asked to reset the password for your LifeSmart account. The link works for one hour.",
    button: "Choose a new password",
    sample: {},
  },
  invite: {
    template: "invite",
    title: m("Invitation"),
    when: m("Someone is invited"),
    subject: "You're invited to {{place}}",
    heading: "{{greeting}} invited to {{place}}",
    body: "{{inviter}} has invited you to {{place}}. One sign-in opens every LifeSmart tool. The link below works for {{days}} days.",
    button: "Set up your account",
    sample: {
      place: "LifeSmart",
      greeting: "Sam, you're",
      inviter: "Alex Morgan",
      days: "7",
    },
  },
  invite_reminder: {
    template: "invite_reminder",
    title: m("Invitation reminder"),
    when: m("An invitation is still waiting"),
    subject: "Reminder: finish setting up your LifeSmart account",
    heading: "{{name}}, your LifeSmart invitation is waiting",
    body: "{{inviter}} invited you to LifeSmart. Your link still works for about {{left}}. Set up your account when you are ready.",
    button: "Set up your account",
    sample: { name: "Sam", inviter: "Alex Morgan", left: "2 days" },
  },
  invite_accepted: {
    template: "invite_accepted_admin",
    title: "Invitation accepted",
    when: "Someone accepts, sent to admins",
    subject: "{{name}} accepted their LifeSmart invitation",
    heading: "Invitation accepted",
    body: "{{name}} ({{email}}) has finished sign-up and joined LifeSmart.",
    button: "Open users",
    sample: { name: "Sam Reed", email: "sam@example.com" },
  },
  invite_request: {
    template: "invite_request",
    title: "New invitation requested",
    when: "Someone's invitation ran out",
    subject: "{{email}} asked for a new invitation",
    heading: "New invitation requested",
    body: "{{email}} said their invitation link had expired or already been used. Send them a new invitation from LifeSmart Accounts if they should still join.",
    button: "Open Accounts",
    sample: { email: "sam@example.com" },
  },
  access_request: {
    template: "access_request",
    title: "App access request",
    when: "Someone asks for a tool",
    subject: "{{who}} asked for access to {{app}}",
    heading: "App access request",
    body: "{{who}} asked for access to {{app}}{{place}}.{{reason}} You can answer in LifeSmart Accounts.",
    button: "Open Accounts",
    sample: {
      who: "Sam Reed (sam@example.com)",
      app: "Buzzer",
      place: " in Oakfield School",
      reason: " They said: I teach Year 9.",
    },
  },
  new_sign_in: {
    template: "new_sign_in",
    title: "New sign-in",
    when: "Someone signs in on a new device",
    subject: "New sign-in on {{device}}",
    heading: "New sign-in on {{device}}",
    body: "Someone just signed in to your LifeSmart account from {{location}} on {{device}}. If this was you, you can ignore this email. If it was not you, use the button to sign that device out and choose a new password.",
    button: "This wasn't me",
    sample: { device: "Chrome on Windows", location: "Leeds, United Kingdom" },
  },
  security_alert: {
    template: "security_alert",
    title: "Security alert",
    when: "Something about the account's security changes",
    subject: "{{what}} on your LifeSmart account",
    heading: "{{what}}",
    body: "This just happened on your LifeSmart account{{from}}. If it was you, there is nothing to do. If it was not, change your password and check your devices now.",
    button: "Check your account",
    sample: { what: "Password changed", from: " from Chrome on Windows, Leeds" },
  },
  security_code: {
    template: "security_code",
    title: "Security code",
    when: "Someone has to prove it is them",
    subject: "{{code}} is your LifeSmart code",
    heading: "Your code is {{code}}",
    body: "{{why}} The code works for {{minutes}} minutes. LifeSmart will never ask you to read it out.",
    button: "Open LifeSmart",
    sample: { code: "482913", why: "Use it to finish changing your settings.", minutes: "10" },
  },
  two_step_reset: {
    template: "security_alert",
    title: "Two-step sign-in reset",
    when: "Staff reset someone's second step",
    subject: "Your LifeSmart two-step sign-in was reset",
    heading: "Two-step sign-in was reset",
    body: "A LifeSmart administrator removed the authenticator app and passkeys on your account and signed you out everywhere, after a support request. Sign in again and set them up on the Security page. If you did not ask for this, contact LifeSmart straight away.",
    button: "Open Security",
    sample: {},
  },
  email_change_confirm: {
    template: "email_change",
    title: "Confirm a new email",
    when: "Someone changes their email, sent to the new one",
    subject: "Confirm your new LifeSmart email",
    heading: "Confirm your new email",
    body: "Use this address to sign in to LifeSmart from now on. Until you confirm it, the old address keeps working. The link works for {{hours}} hours.",
    button: "Confirm email",
    sample: { hours: "24" },
  },
  email_change_notice: {
    template: "email_change",
    title: "Email about to change",
    when: "Someone changes their email, sent to the old one",
    subject: "Your LifeSmart email is about to change",
    heading: "Your email is about to change",
    body: "Someone signed in to your account asked to change its email to {{to}}. If it was you, there is nothing to do. If not, stop it now: we will also sign out every device. You can still undo this for {{days}} days after it happens.",
    button: "Stop this change",
    sample: { to: "new@example.com", days: "7" },
  },
  recovery_start: {
    template: "recovery",
    title: "Account recovery",
    when: "Someone is locked out and asks for help",
    subject: "Get back into your LifeSmart account",
    heading: "Get back into your account",
    body: "Use this if you have lost your phone, passkey or backup codes. Once you confirm, there is a {{hours}} hour wait, so the real owner has time to stop it. The link works for one hour.",
    button: "Start recovery",
    sample: { hours: "48" },
  },
  recovery_staff: {
    template: "recovery",
    title: "Account recovery for staff",
    when: "Someone whose role needs two-step sign-in is locked out",
    subject: "Get back into your LifeSmart account",
    heading: "Get back into your account",
    body: "Your LifeSmart role needs two-step sign-in, so an owner or admin has to reset it for you. Contact them another way than email, so they know it is really you.",
    button: "Open help",
    sample: {},
  },
  recovery_waiting: {
    template: "recovery",
    title: "Recovery has started",
    when: "Recovery is confirmed and the wait begins",
    subject: "Someone is recovering your LifeSmart account",
    heading: "Account recovery has started",
    body: "In {{hours}} hours, two-step sign-in and passkeys can be removed from your account. If this is you, wait for that time to pass and open the same link again. If not, stop it now.",
    button: "Stop recovery",
    sample: { hours: "48" },
  },
  support_request: {
    template: "support",
    title: "New support request",
    when: "Someone asks for help, sent to admins",
    subject: "Support request: {{topic}}",
    heading: "{{topic}}",
    body: "{{who}} asked for help. Read it and reply from the admin console.",
    button: "Open request",
    sample: { topic: "I cannot sign in", who: "Sam Reed" },
  },
  support_reply: {
    template: "support",
    title: "Support reply",
    when: "Staff answer a request",
    subject: "About your question to LifeSmart",
    heading: "About your question",
    body: "{{reply}}",
    button: "Open help",
    sample: { reply: "Thanks for getting in touch. Your access is back, so please try again." },
  },
  privilege_change: {
    template: "security_alert",
    title: "Admin access changed",
    when: "Someone becomes or stops being an owner or admin, sent to owners",
    subject: "{{person}} {{change}}",
    heading: "Admin access changed",
    body: "{{person}} {{change}}. {{actor}} made this change. If you did not expect it, open their page and put it back.",
    button: "Open their page",
    sample: { person: "Sam Reed", change: "is now an admin", actor: "Alex Morgan" },
  },
  audit_broken: {
    template: "security_alert",
    title: "Audit log does not match",
    when: "The daily check finds rows changed or missing, sent to owners",
    subject: "The LifeSmart audit log has been changed",
    heading: "The audit log does not match",
    body: "Rows in the audit log were changed or removed outside LifeSmart accounts, starting at row {{row}}. Only someone with database access can do this. Follow the audit log runbook now.",
    button: "Open the audit log",
    sample: { row: "1204" },
  },
  backup_late: {
    template: "security_alert",
    title: "Backups have stopped",
    when: "There has been no database backup for over a day, sent to owners",
    subject: "LifeSmart accounts has not been backed up",
    heading: "Backups have stopped",
    body: "The last backup of the accounts database was on {{date}}. There should be one every day. Follow the backups runbook to find out why.",
    button: "Open System",
    sample: { date: "3 November 2026" },
  },
  webhook_failing: {
    template: "other",
    title: "Webhook not working",
    when: "We gave up sending something to an app, sent to owners",
    subject: "{{name}} is not getting our updates",
    heading: "A webhook has stopped working",
    body: "We tried for two days to tell {{name}} about a change and could not. The last problem was: {{error}}. Fix the app, then press Send again.",
    button: "Open the webhook",
    sample: { name: "Net Worth Tool", error: "Answered 500" },
  },
  key_ending: {
    template: "other",
    title: "API key ending",
    when: "14 and 3 days before an API key stops working, sent to owners",
    subject: "API key {{key}} stops on {{date}}",
    heading: "An API key is about to stop",
    body: "The key {{key}} for {{app}} stops working after {{date}}. Replace it before then, or whatever uses it will break.",
    button: "Open the key",
    sample: { key: "Weekly report", app: "accounts", date: "12 January 2027" },
  },
  access_review: {
    template: "other",
    title: "Access review",
    when: "A review starts or is late, sent to owners",
    subject: "Check who has admin access by {{date}}",
    heading: "Time to check admin access",
    body: "Look at everyone with owner or admin access and confirm they still need it, by {{date}}. It takes a few minutes.",
    button: "Start checking",
    sample: { date: "14 January 2027" },
  },
  emergency_used: {
    template: "security_alert",
    title: "Emergency account used",
    when: "Someone signs in to an emergency account, sent to owners",
    subject: "Someone signed in to an emergency account",
    heading: "An emergency account was used",
    body: "{{account}} just signed in from {{ip}}. If nobody planned this, disable the account and sign it out everywhere.",
    button: "Open emergency accounts",
    sample: { account: "emergency@lifesmart.example", ip: "203.0.113.7" },
  },
  tool_ending: {
    template: "other",
    title: "Access is ending",
    when: "14 and 3 days before a tool or trial ends, sent to its owners",
    subject: "{{tool}} for {{organisation}} ends on {{date}}",
    heading: "{{tool}} ends on {{date}}",
    body: "{{organisation}} can use {{tool}} until {{date}}. After that its people can no longer open it. Get in touch if you want to keep it.",
    button: "Get in touch",
    sample: { tool: "Buzzer", organisation: "Oakfield School", date: "31 January 2027" },
  },
  billing_payment_failed: {
    template: "other",
    title: "Card payment failed",
    when: "A card payment does not go through, sent to the billing contact and owners",
    subject: "A payment for {{organisation}} did not go through",
    heading: "Your payment did not go through",
    body: "We could not take {{amount}} for {{organisation}}. Your tools still work, and we will try again in a few days. Check that the card is up to date.",
    button: "Check your card",
    sample: { organisation: "Oakfield School", amount: "£1,200.00" },
  },
  billing_invoice_late: {
    template: "other",
    title: "Invoice is late",
    when: "1, 7 and 14 days after an invoice was due, sent to the billing contact and owners",
    subject: "Invoice {{number}} for {{organisation}} is late",
    heading: "An invoice is late",
    body: "Invoice {{number}} for {{amount}} was due on {{date}}. If you have just paid it, there is nothing to do.",
    button: "See the invoice",
    sample: {
      organisation: "Oakfield School",
      number: "LIFE-0004",
      amount: "£1,200.00",
      date: "3 January 2027",
    },
  },
  billing_renewal: {
    template: "other",
    title: "Subscription renews soon",
    when: "30 days before a yearly subscription renews, sent to the billing contact and owners",
    subject: "{{plan}} for {{organisation}} renews on {{date}}",
    heading: "Your subscription renews on {{date}}",
    body: "{{plan}} for {{organisation}} renews on {{date}}. There is nothing to do if you want to keep it. To change seats or stop it, get in touch before then.",
    button: "See your billing",
    sample: { plan: "Live for schools", organisation: "Oakfield School", date: "1 September 2027" },
  },
  billing_alert: {
    template: "security_alert",
    title: "Payment went back",
    when: "A payment is refunded, disputed or reported as fraud, sent to owners",
    subject: "A payment from {{organisation}} {{what}}",
    heading: "Look at a payment",
    body: "A payment of {{amount}} from {{organisation}} {{what}}. Their tools have not changed. Open Stripe to answer it, then decide here what they should keep.",
    button: "Open the organisation",
    sample: { organisation: "Oakfield School", amount: "£1,200.00", what: "was refunded" },
  },
  org_welcome: {
    template: "welcome",
    title: m("Welcome"),
    when: m("Someone joins an organisation"),
    subject: "Welcome to {{organisation}} on LifeSmart",
    heading: "Welcome, {{name}}",
    body: "Your LifeSmart account for {{organisation}} is ready. One sign-in opens every tool you have been given.",
    button: "Open your tools",
    sample: { name: "Sam", organisation: "Oakfield School" },
  },
  access_answer: {
    template: "access_request",
    title: "Answer to a tool request",
    when: "An admin answers someone who asked for a tool",
    subject: "{{answer}} {{app}}",
    heading: "{{answer}} {{app}}",
    body: "{{who}} answered your request for {{app}}.{{reply}}",
    button: "Open LifeSmart",
    sample: {
      app: "Buzzer",
      answer: "You can now open",
      who: "Priya Shah",
      reply: " They said: See you on Monday.",
    },
  },
  org_request: {
    template: "other",
    title: "An organisation asks for something",
    when: "An organisation asks for seats, a tool or a renewal, sent to its account manager",
    subject: "{{organisation}} asked for {{what}}",
    heading: "{{organisation}} asked for {{what}}",
    body: "{{who}} asked for this in their LifeSmart portal.{{note}}",
    button: "Answer the request",
    sample: {
      organisation: "Oakfield School",
      what: "60 seats for Buzzer",
      who: "Priya Shah",
      note: " They said: We have two new classes.",
    },
  },
  org_request_answer: {
    template: "other",
    title: "Answer to an organisation",
    when: "Staff answer an organisation's request",
    subject: "{{answer}}: {{what}}",
    heading: "{{answer}}: {{what}}",
    body: "LifeSmart answered the request {{organisation}} made.{{reply}}",
    button: "Open your organisation",
    sample: {
      organisation: "Oakfield School",
      what: "60 seats for Buzzer",
      answer: "Yes",
      reply: " The new seats are ready to use.",
    },
  },
  seats_low: {
    template: "other",
    title: "Seats are running out",
    when: "A tool reaches 80% and 100% of its seats, sent to owners and admins",
    subject: "{{organisation}} has used {{used}} of {{seats}} seats for {{tool}}",
    heading: "{{used}} of {{seats}} seats used",
    body: "{{organisation}} has used {{used}} of its {{seats}} seats for {{tool}}. {{next}}",
    button: "See your seats",
    sample: {
      organisation: "Oakfield School",
      used: "32",
      seats: "40",
      tool: "Buzzer",
      next: "Ask for more before you run out.",
    },
  },
  domain_lost: {
    template: "other",
    title: "Domain no longer proven",
    when: "A domain's DNS record has been missing for a week, sent to owners and admins",
    subject: "We can no longer see your record for {{domain}}",
    heading: "{{domain}} is no longer proven",
    body: "The DNS record that proves {{organisation}} owns {{domain}} has been missing for a week. People with that address now need an invitation to join. Put the record back to turn it on again.",
    button: "Open your domains",
    sample: { domain: "oakfield.sch.uk", organisation: "Oakfield School" },
  },
  directory_check: {
    template: "other",
    title: "People list needs a look",
    when: "A daily sync of an organisation's people failed or would remove a lot of them, sent to owners and admins",
    subject: "Your list of people from {{source}} needs a look",
    heading: "Your list of people needs a look",
    body: "{{what}} Nobody at {{organisation}} loses access until you decide.",
    button: "Open your directory",
    sample: {
      organisation: "Oakfield School",
      source: "Google Workspace",
      what: "The latest list would remove 24 people, so we have not changed anything yet.",
    },
  },
  delivery_alert: {
    template: "other",
    title: "Emails are not arriving",
    when: "Too many emails bounce, sent to owners",
    subject: "LifeSmart emails are not all arriving",
    heading: "Emails are not all arriving",
    body: "In the last day {{failed}} of {{sent}} emails bounced or were marked as spam. Check the addresses before sending more, or email providers may start blocking LifeSmart.",
    button: "Open the email log",
    sample: { failed: "12", sent: "140" },
  },
  account_deletion: {
    template: "security_alert",
    title: "Account being deleted",
    when: "Someone asks to delete their account",
    subject: "Your LifeSmart account will be deleted on {{date}}",
    heading: "Your account will be deleted on {{date}}",
    body: "You asked us to delete your LifeSmart account, and we have signed you out everywhere. Changed your mind, or was it not you? Keep the account before {{date}} and nothing is lost.",
    button: "Keep my account",
    sample: { date: "31 January 2027" },
  },
  data_copy: {
    template: "security_alert",
    title: "Copy of someone's data",
    when: "Someone asks for a link to their data",
    subject: "Your LifeSmart data is ready",
    heading: "Your data is ready",
    body: "Download a copy of what LifeSmart Accounts holds about you. The link works for 24 hours, and you may have to sign in first.",
    button: "Get my data",
    sample: {},
  },
  weekly_summary: {
    template: "weekly_summary",
    title: "Weekly summary",
    when: "Mondays, to people who run an organisation and turned it on",
    subject: "{{organisation}} this week",
    heading: "This week at {{organisation}}",
    body: "Joined: {{joined}}. Invited and not joined yet: {{invited}}. Waiting for an answer about an app: {{asked}}.",
    button: "See your people",
    sample: {
      organisation: "Oakfield School",
      joined: "4 people",
      invited: "2 people",
      asked: "1 person",
    },
  },
});

export type WordingId = keyof typeof WORDINGS;
export const isWordingId = (v: unknown): v is WordingId =>
  typeof v === "string" && Object.hasOwn(WORDINGS, v);

const NAME = /\{\{(\w+)\}\}/g;
export const fill = (text: string, vars: Record<string, string>) =>
  text.replace(NAME, (_, name: string) => vars[name] ?? "");
export const namesIn = (text: string) => [...text.matchAll(NAME)].map((m) => m[1]!);
/** Everything a wording may use. */
export const variables = (id: WordingId) => Object.keys(WORDINGS[id].sample);

export function applyWording(words: Wording, vars: Record<string, string>) {
  return {
    subject: fill(words.subject, vars).replace(/\s+/g, " "),
    heading: fill(words.heading, vars),
    body: fill(words.body, vars),
    button: fill(words.button, vars),
  };
}

export function wordedMail(
  id: WordingId,
  opts: { to: string; url: string; vars?: Record<string, string>; organisationId?: string | null },
): Mail {
  const vars = opts.vars ?? {};
  const { button, ...words } = applyWording(WORDINGS[id], vars);
  return {
    to: opts.to,
    ...words,
    action: { label: button, url: opts.url },
    template: WORDINGS[id].template,
    wording: { id, vars, organisationId: opts.organisationId ?? null },
  };
}

/** What is wrong with an edit, by field. Null when it can be saved. */
export function checkWording(id: WordingId, words: Partial<Record<keyof Wording, unknown>>) {
  const allowed = new Set(variables(id));
  const limits = { subject: 150, heading: 150, body: 2000, button: 40 } as const;
  for (const field of Object.keys(limits) as (keyof Wording)[]) {
    const text = String(words[field] ?? "").trim();
    if (!text) return { field, message: "This cannot be empty." };
    if (text.length > limits[field]) {
      return { field, message: `Use ${limits[field]} characters or fewer.` };
    }
    const unknown = namesIn(text).find((name) => !allowed.has(name));
    if (unknown) return { field, message: `{{${unknown}}} is not available in this email.` };
  }
  // A code or a reply that is not in the email makes it useless.
  const need = (
    { security_code: "code", support_reply: "reply" } as Partial<Record<WordingId, string>>
  )[id];
  if (need && !namesIn(`${String(words.heading)} ${String(words.body)}`).includes(need)) {
    return { field: "body" as const, message: `Keep {{${need}}} in the email.` };
  }
  return null;
}

/** What the email log calls each kind. */
export const TEMPLATE_NAMES: Record<string, string> = {
  invite: "Invitation",
  invite_reminder: "Reminder",
  invite_accepted_admin: "Invitation accepted",
  invite_request: "Invitation request",
  welcome: "Welcome",
  verification: "Confirm email",
  password_reset: "Password reset",
  access_request: "Access request",
  new_sign_in: "New sign-in",
  security_alert: "Security alert",
  security_code: "Security code",
  email_change: "Email change",
  recovery: "Recovery",
  support: "Support",
  other: "Other",
};
