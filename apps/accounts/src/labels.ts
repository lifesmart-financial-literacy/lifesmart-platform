import { languageTag, m, t } from "./i18n";
// Human-readable labels for audit actions and email statuses, plus UK
// relative times. Used by unit tests and inlined into the admin client.

export const ACTION_LABELS: Record<string, string> = {
  "account.created": "Account created",
  "admin.granted": "Admin granted",
  "admin.revoked": "Admin removed",
  "domain.added": "Domain added",
  "domain.removed": "Domain removed",
  "invite.created": m("Invitation sent"),
  "invite.requested": m("New invitation requested"),
  "invite.reminded": m("Invitation reminder sent"),
  "invite.resent": m("Invitation sent again"),
  "invite.link_copied": m("Invitation link copied"),
  "invite.revoked": m("Invitation cancelled"),
  "invite.staff-set": m("Staff details updated"),
  "onboarding.updated": "Onboarding settings updated",
  "onboarding.test_welcome": "Test welcome email sent",
  "override.deleted": "Exception removed",
  "override.set": "Exception added",
  "role.created": "Role created",
  "role.deleted": "Role deleted",
  "role.updated": "Role updated",
  "roles.updated": "Roles updated",
  "staff.updated": "Staff details updated",
  "profile.updated": "Profile updated",
  "user.disabled": "Account disabled",
  "user.enabled": "Account enabled",
  "session.revoked": "Session signed out",
  "audit.exported": "Audit log exported",
  "email_log.exported": "Email log exported",
  "logs.purged": "Old logs removed",
  "logs.retention_updated": "Log retention updated",
  "account.exported": "Own data downloaded",
  "account.deleted": "Own account deleted",
  "account.delete_asked": "Asked to delete own account",
  "account.delete_stopped": "Account kept, not deleted",
  "account.erased": "Account deleted",
  "user.data_exported": "Copy of a person's data made",
  "api_key.created": "API key made",
  "api_key.limits": "API key limits changed",
  "api_key.revoked": "API key turned off",
  "api_key.rotated": "API key replaced",
  "client.created": "App connected",
  "client.disabled": "App turned off",
  "client.enabled": "App turned on",
  "client.removed": "App removed",
  "client.secret_replaced": "App secret replaced",
  "client.updated": "App updated",
  "data.retention_updated": "Data retention updated",
  "email.blocked": "Stopped emailing an address",
  "email.unblocked": "Started emailing an address again",
  "email_wording.reset": "Email wording put back",
  "email_wording.saved": "Email wording changed",
  "email_wording.tested": "Test email sent",
  "flag.created": "Feature flag made",
  "invite.restored": m("Invitation brought back"),
  "invite.link.created": m("Invitation link made"),
  "invite.link.revoked": m("Invitation link turned off"),
  "invite.link.used": m("Invitation link used"),
  "invite.template.saved": "Invitation template saved",
  "invite.template.removed": "Invitation template removed",
  "org.domain.restored": m("Domain put back"),
  "policy.published": "Policy version added",
  "policy.acceptance_exported": "Policy agreements exported",
  "org.agreement.accepted": m("Data processing agreement accepted"),
  "review.opened": "Access review started",
  "review.kept": "Access confirmed in a review",
  "review.exported": "Access review exported",
  "emergency.added": "Emergency account added",
  "emergency.removed": "Emergency account removed",
  "emergency.used": "Emergency account signed in",
  "flag.removed": "Feature flag removed",
  "flag.updated": "Feature flag changed",
  "insights.exported": "Insights exported",
  "invite.accepted": m("Invitation accepted"),
  "invite.declined": m("Invitation declined"),
  "maintenance.ended": "Maintenance ended",
  "maintenance.started": "Maintenance started",
  "mfa.reset": "Two-step sign-in reset",
  "note.added": "Note added",
  "note.removed": "Note removed",
  "notice.ended": "Notice taken down",
  "notice.published": "Notice published",
  "org.activated": m("Organisation turned back on"),
  "org.created": m("Organisation created"),
  "app.access.approved": m("Tool request approved"),
  "app.access.denied": m("Tool request turned down"),
  "org.brand.saved": m("Branding changed"),
  "org.contacts.saved": m("Contacts changed"),
  "org.account_manager": m("Account manager changed"),
  "org.domain.verified": m("Domain proven"),
  "org.domain.lost": m("Domain no longer proven"),
  "org.email.saved": m("Email wording changed"),
  "org.email.reset": m("Email wording put back"),
  "org.group.created": m("Group created"),
  "org.group.updated": m("Group changed"),
  "org.group.removed": m("Group deleted"),
  "org.group.people_added": m("People added to a group"),
  "org.group.person_removed": m("Removed from a group"),
  "org.group.manager": m("Group manager changed"),
  "org.history.exported": m("History exported"),
  "org.request.sent": m("Asked LifeSmart"),
  "org.request.approved": m("LifeSmart said yes"),
  "org.request.declined": m("LifeSmart said no"),
  "org.security.saved": m("Security rules changed"),
  "org.sso.saved": m("Single sign-on set up"),
  "org.sso.switched": m("Who uses single sign-on changed"),
  "org.sso.removed": m("Single sign-on removed"),
  "org.sso.failed": m("Single sign-on failed"),
  "org.directory.saved": m("Directory connected"),
  "org.directory.token": m("Directory token made"),
  "org.directory.answered": m("Directory changes answered"),
  "org.directory.group": m("Directory group changed"),
  "org.directory.removed": m("Directory disconnected"),
  "org.tool.shared": m("Who can open a tool changed"),
  "org.trust_access": m("What the trust can do changed"),
  "org.domain.added": m("Organisation domain added"),
  "org.domain.removed": m("Organisation domain removed"),
  "org.billing.started": m("Subscription started"),
  "org.billing.seats": m("Paid seats changed"),
  "org.billing.cancelled": m("Subscription will not renew"),
  "org.billing.kept": m("Subscription will renew after all"),
  "org.billing.checked": m("Payments checked with Stripe"),
  "org.billing.checkout": m("Went to pay by card"),
  "billing.plan.added": "Plan added",
  "billing.plan.changed": "Plan changed",
  "org.entitlement.billed": m("Tool changed by a subscription"),
  "org.entitlement.removed": m("Tool taken away"),
  "org.entitlement.saved": m("Tool changed"),
  "org.exported": m("Organisations exported"),
  "org.invite.created": m("Invited to an organisation"),
  "org.member.added": m("Added to an organisation"),
  "org.member.removed": m("Removed from an organisation"),
  "org.member.role": m("Organisation role changed"),
  "org.support.closed": m("LifeSmart support finished looking"),
  "org.support.opened": m("LifeSmart support opened the organisation"),
  "org.suspended": m("Organisation suspended"),
  "org.updated": m("Organisation updated"),
  "support.closed": "Support request closed",
  "support.opened": "Support request opened again",
  "tag.added": "Tag added",
  "tag.removed": "Tag removed",
  "user.leaving_cancelled": "Leaving date removed",
  "user.leaving_scheduled": "Leaving date set",
  "user.offboarded": "Leaver's access removed",
  "user.signed_out": "Signed out everywhere",
  "user.trust_cleared": "Trusted devices cleared",
  "user.verification_resent": "Confirmation email sent again",
  "users.exported": "People exported",
  "webhook.created": "Webhook made",
  "webhook.updated": "Webhook changed",
  "webhook.enabled": "Webhook turned on",
  "webhook.disabled": "Webhook turned off",
  "webhook.secret_replaced": "Webhook secret replaced",
  "webhook.removed": "Webhook removed",
  "webhook.tested": "Webhook tested",
  "webhook.replayed": "Webhook sent again",
  "view_as.ended": "Stopped viewing an account",
  "view_as.started": "Started viewing an account",
};

export const STATUS_LABELS: Record<string, string> = {
  accepted: "Accepted",
  bounced: "Bounced",
  clicked: "Clicked",
  complained: "Complained",
  delayed: "Delayed",
  "delivery.delayed": "Delayed",
  delivered: "Delivered",
  expired: "Expired",
  failed: "Failed",
  opened: "Opened",
  pending: "Pending",
  queued: "Queued",
  revoked: "Cancelled",
  scheduled: "Scheduled",
  sent: "Sent",
  suppressed: "Suppressed",
};

/** Lowercase and treat ., _ and - as the same separator so Delivery_delayed matches delivery.delayed. */
export function normalizeCode(code: string): string {
  return String(code || "")
    .trim()
    .toLowerCase()
    .replace(/[._-]+/g, ".");
}

export function titleCaseUnknown(code: string): string {
  return String(code || "")
    .replace(/[._-]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function lookup(map: Record<string, string>, code: string): string | undefined {
  const key = normalizeCode(code);
  return map[code] ?? map[key] ?? map[key.replace(/^delivery\./, "")];
}

export function actionLabel(code: string): string {
  return t(lookup(ACTION_LABELS, code) ?? titleCaseUnknown(code));
}

export function statusLabel(code: string): string {
  return lookup(STATUS_LABELS, code) ?? titleCaseUnknown(code);
}

const LONDON = "Europe/London";

function londonYmd(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: LONDON,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const grab = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${grab("year")}-${grab("month")}-${grab("day")}`;
}

export function exactTimeUk(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(languageTag(), {
    timeZone: LONDON,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function relativeTimeUk(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const sec = Math.round((now.getTime() - d.getTime()) / 1000);
  if (sec < 45) return t("Just now");
  if (sec < 60 * 60) return t`${Math.max(1, Math.round(sec / 60))}m ago`;
  const that = londonYmd(d);
  const today = londonYmd(now);
  const yesterday = londonYmd(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  if (that === yesterday) return t("Yesterday");
  if (sec < 22 * 60 * 60 && that === today) return t`${Math.max(1, Math.round(sec / 3600))}h ago`;
  const sameYear = that.slice(0, 4) === today.slice(0, 4);
  return d.toLocaleDateString(languageTag(), {
    timeZone: LONDON,
    day: "numeric",
    month: "short",
    year: sameYear ? undefined : "numeric",
  });
}

/** JS snippet inlined at the top of the admin IIFE so the browser uses the same maps. */
export function labelsRuntimeJs(): string {
  return `
  var ACTION_LABELS = ${JSON.stringify(ACTION_LABELS)};
  var STATUS_LABELS = ${JSON.stringify(STATUS_LABELS)};
  function normalizeCode(code) {
    return String(code || "").trim().toLowerCase().replace(/[._-]+/g, ".");
  }
  function titleCaseUnknown(code) {
    return String(code || "").replace(/[._-]+/g, " ").trim().replace(/\\s+/g, " ").replace(/\\b\\w/g, function (c) { return c.toUpperCase(); });
  }
  function lookupLabel(map, code) {
    var key = normalizeCode(code);
    return map[key] || map[code] || map[key.replace(/^delivery\\./, "")] || "";
  }
  function actionLabel(code) { return lookupLabel(ACTION_LABELS, code) || titleCaseUnknown(code); }
  function statusLabel(code) { return lookupLabel(STATUS_LABELS, code) || titleCaseUnknown(code); }
  function statusTone(code) {
    var key = normalizeCode(code).replace(/^delivery\\./, "");
    if (["delivered","opened","clicked","accepted","active","ok"].indexOf(key) >= 0) return "delivered";
    if (key === "delayed" || key.indexOf("delay") >= 0) return "delayed";
    if (["bounced","failed","complained","suppressed","error"].indexOf(key) >= 0) return "bounced";
    if (key === "pending") return "pending";
    if (["disabled","expired","revoked"].indexOf(key) >= 0) return "disabled";
    return "sent";
  }
  function personLabel(value, directory) {
    if (!value || !String(value).trim()) return "System";
    var v = String(value).trim();
    if (/^system$/i.test(v)) return "System";
    var cli = v.match(/^cli:(.*)$/i);
    if (cli) return cli[1] ? "CLI (" + cli[1] + ")" : "CLI";
    var list = directory || [];
    var needle = v.toLowerCase();
    for (var i = 0; i < list.length; i++) {
      var email = (list[i].email || "").toLowerCase();
      var id = (list[i].id || "").toLowerCase();
      if ((email && email === needle) || (id && id === needle)) {
        if (list[i].name && String(list[i].name).trim()) return String(list[i].name).trim();
        if (list[i].email && String(list[i].email).trim()) return String(list[i].email).trim();
        break;
      }
    }
    return v;
  }
  function exactTimeUk(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  function relativeTimeUk(iso, now) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var current = now ? new Date(now) : new Date();
    var sec = Math.round((current.getTime() - d.getTime()) / 1000);
    if (sec < 45) return "Just now";
    if (sec < 60 * 60) return Math.max(1, Math.round(sec / 60)) + "m ago";
    function ymd(x) {
      return x.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
    }
    var that = ymd(d), today = ymd(current);
    var yesterday = ymd(new Date(current.getTime() - 86400000));
    if (that === yesterday) return "Yesterday";
    if (sec < 22 * 60 * 60 && that === today) return Math.max(1, Math.round(sec / 3600)) + "h ago";
    var sameYear = that.slice(0, 4) === today.slice(0, 4);
    return d.toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: sameYear ? undefined : "numeric" });
  }
`;
}
