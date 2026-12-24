// Human-readable labels for audit actions and email statuses, plus UK
// relative times. Used by unit tests and inlined into the admin client.

export const ACTION_LABELS: Record<string, string> = {
  "account.created": "Account created",
  "admin.granted": "Admin granted",
  "admin.revoked": "Admin removed",
  "domain.added": "Domain added",
  "domain.removed": "Domain removed",
  "invite.created": "Invite sent",
  "invite.requested": "New invite requested",
  "invite.reminded": "Invite reminder sent",
  "invite.resent": "Invite resent",
  "invite.link_copied": "Invite link copied",
  "invite.revoked": "Invite revoked",
  "invite.staff-set": "Staff details updated",
  "onboarding.updated": "Onboarding settings updated",
  "onboarding.test_welcome": "Test welcome email sent",
  "override.deleted": "Override removed",
  "override.set": "Override added",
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
  revoked: "Revoked",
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
  return map[key] ?? map[code] ?? map[key.replace(/^delivery\./, "")];
}

export function actionLabel(code: string): string {
  return lookup(ACTION_LABELS, code) ?? titleCaseUnknown(code);
}

export function statusLabel(code: string): string {
  return lookup(STATUS_LABELS, code) ?? titleCaseUnknown(code);
}

export type BadgeTone =
  "delivered" | "delayed" | "bounced" | "sent" | "pending" | "active" | "disabled";

export function statusTone(code: string): BadgeTone {
  const key = normalizeCode(code).replace(/^delivery\./, "");
  if (["delivered", "opened", "clicked", "accepted", "active", "ok"].includes(key))
    return "delivered";
  if (key === "delayed" || key.includes("delay")) return "delayed";
  if (["bounced", "failed", "complained", "suppressed", "error"].includes(key)) return "bounced";
  if (key === "pending") return "pending";
  if (["disabled", "expired", "revoked"].includes(key)) return "disabled";
  return "sent";
}

export function personLabel(
  value: string | null | undefined,
  directory: { email?: string | null; name?: string | null; id?: string | null }[] = [],
): string {
  if (!value || !String(value).trim()) return "System";
  const v = String(value).trim();
  if (/^system$/i.test(v)) return "System";
  const cli = v.match(/^cli:(.*)$/i);
  if (cli) return cli[1] ? `CLI (${cli[1]})` : "CLI";
  const needle = v.toLowerCase();
  const hit = directory.find((p) => {
    const email = (p.email || "").toLowerCase();
    const id = (p.id || "").toLowerCase();
    return (email && email === needle) || (id && id === needle);
  });
  if (hit && hit.name && hit.name.trim()) return hit.name.trim();
  if (hit && hit.email && hit.email.trim()) return hit.email.trim();
  return v;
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
  return d.toLocaleString("en-GB", {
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
  if (sec < 45) return "Just now";
  if (sec < 60 * 60) return `${Math.max(1, Math.round(sec / 60))}m ago`;
  const that = londonYmd(d);
  const today = londonYmd(now);
  const yesterday = londonYmd(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  if (that === yesterday) return "Yesterday";
  if (sec < 22 * 60 * 60 && that === today) return `${Math.max(1, Math.round(sec / 3600))}h ago`;
  const sameYear = that.slice(0, 4) === today.slice(0, 4);
  return d.toLocaleDateString("en-GB", {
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
