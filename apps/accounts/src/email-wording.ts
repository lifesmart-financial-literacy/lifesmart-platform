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
    title: "Invitation",
    when: "Someone is invited",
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
    title: "Invitation reminder",
    when: "An invitation is still waiting",
    subject: "Reminder: finish setting up your LifeSmart account",
    heading: "{{name}}, your LifeSmart invite is waiting",
    body: "{{inviter}} invited you to LifeSmart. Your link still works for about {{left}}. Set up your account when you are ready.",
    button: "Set up your account",
    sample: { name: "Sam", inviter: "Alex Morgan", left: "2 days" },
  },
  invite_accepted: {
    template: "invite_accepted_admin",
    title: "Invitation accepted",
    when: "Someone accepts, sent to admins",
    subject: "{{name}} accepted their LifeSmart invite",
    heading: "Invite accepted",
    body: "{{name}} ({{email}}) has finished sign-up and joined LifeSmart.",
    button: "Open users",
    sample: { name: "Sam Reed", email: "sam@example.com" },
  },
  invite_request: {
    template: "invite_request",
    title: "New invite requested",
    when: "Someone's invitation ran out",
    subject: "{{email}} asked for a new invite",
    heading: "New invite requested",
    body: "{{email}} said their invitation link had expired or already been used. Send them a fresh invite from LifeSmart Accounts if they should still join.",
    button: "Open Accounts",
    sample: { email: "sam@example.com" },
  },
  access_request: {
    template: "access_request",
    title: "App access request",
    when: "Someone asks for a tool",
    subject: "{{who}} asked for access to {{app}}",
    heading: "App access request",
    body: "{{who}} asked for access to {{app}}{{place}}. You can review it in LifeSmart Accounts.",
    button: "Open Accounts",
    sample: { who: "Sam Reed (sam@example.com)", app: "Buzzer", place: " in Oakfield School" },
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
  invite_accepted_admin: "Invite accepted",
  invite_request: "Invite request",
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
