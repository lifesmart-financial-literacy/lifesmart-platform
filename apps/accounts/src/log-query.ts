import { normalizeCode } from "./labels";

export const LOG_PAGE_MAX = 50;
export const LOG_EXPORT_MAX = 5000;
export const DEFAULT_AUDIT_RETENTION_DAYS = 365;
export const DEFAULT_EMAIL_RETENTION_DAYS = 180;
export const MIN_RETENTION_DAYS = 30;
export const MAX_RETENTION_DAYS = 3650;

export type LogCursor = { at: string; id: string };

export type AuditListFilter = {
  q: string;
  actor: string;
  action: string;
  target: string;
  from: Date | null;
  to: Date | null;
  cursor: LogCursor | null;
  limit: number;
};

export type EmailListFilter = {
  q: string;
  status: string;
  to: string;
  from: Date | null;
  toDate: Date | null;
  cursor: LogCursor | null;
  limit: number;
};

export type LogSettings = {
  auditRetentionDays: number;
  emailRetentionDays: number;
  lastPurgedAt: Date | null;
};

export type AuditRow = {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  target: string | null;
  detail: Record<string, unknown> | null;
  ip: string | null;
  requestId: string | null;
  createdAt: Date;
};

export function clampLogLimit(raw: unknown, fallback = LOG_PAGE_MAX, max = LOG_PAGE_MAX): number {
  const n = typeof raw === "string" || typeof raw === "number" ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(max, Math.floor(n));
}

export function clampRetentionDays(raw: unknown, fallback: number): number {
  const n = typeof raw === "string" || typeof raw === "number" ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return fallback;
  const days = Math.floor(n);
  if (days < MIN_RETENTION_DAYS) return MIN_RETENTION_DAYS;
  if (days > MAX_RETENTION_DAYS) return MAX_RETENTION_DAYS;
  return days;
}

export function encodeLogCursor(at: Date, id: string): string {
  return btoa(`${at.toISOString()}\t${id}`)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function decodeLogCursor(raw: string | null | undefined): LogCursor | null {
  if (!raw || typeof raw !== "string") return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const i = raw.lastIndexOf("_");
    if (i > 0) {
      const at = raw.slice(0, i);
      const id = raw.slice(i + 1);
      if (id && !Number.isNaN(Date.parse(at))) return { at, id };
    }
  }
  try {
    const padded = raw.replace(/-/g, "+").replace(/_/g, "/");
    const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
    const text = atob(padded + pad);
    const tab = text.indexOf("\t");
    if (tab < 1) return null;
    const at = text.slice(0, tab);
    const id = text.slice(tab + 1);
    if (!id || Number.isNaN(Date.parse(at))) return null;
    return { at, id };
  } catch {
    return null;
  }
}

function param(url: URL, name: string): string {
  return (url.searchParams.get(name) || "").trim();
}

/** A day picked in a form. "Up to" a day includes that day. */
function parseWhen(raw: string, end = false): Date | null {
  if (!raw) return null;
  if (end && /^\d{4}-\d{2}-\d{2}$/.test(raw)) raw += "T23:59:59.999Z";
  const t = Date.parse(raw);
  if (Number.isNaN(t)) return null;
  return new Date(t);
}

export function parseAuditFilter(url: URL, opts?: { export?: boolean }): AuditListFilter {
  const max = opts?.export ? LOG_EXPORT_MAX : LOG_PAGE_MAX;
  const fallback = opts?.export ? LOG_EXPORT_MAX : LOG_PAGE_MAX;
  return {
    q: param(url, "q").slice(0, 200),
    actor: param(url, "actor").slice(0, 254),
    action: param(url, "action").slice(0, 80),
    target: param(url, "target").slice(0, 254),
    from: parseWhen(param(url, "from")),
    to: parseWhen(param(url, "to"), true),
    cursor: opts?.export ? null : decodeLogCursor(param(url, "cursor")),
    limit: clampLogLimit(param(url, "limit"), fallback, max),
  };
}

export function parseEmailFilter(url: URL, opts?: { export?: boolean }): EmailListFilter {
  const max = opts?.export ? LOG_EXPORT_MAX : LOG_PAGE_MAX;
  const fallback = opts?.export ? LOG_EXPORT_MAX : LOG_PAGE_MAX;
  return {
    q: param(url, "q").slice(0, 200),
    status: param(url, "status").slice(0, 80),
    to: param(url, "to").slice(0, 254),
    from: parseWhen(param(url, "from")),
    toDate: parseWhen(param(url, "until"), true),
    cursor: opts?.export ? null : decodeLogCursor(param(url, "cursor")),
    limit: clampLogLimit(param(url, "limit"), fallback, max),
  };
}

function hay(parts: unknown[]): string {
  return parts
    .map((p) => (p == null ? "" : typeof p === "string" ? p : JSON.stringify(p)))
    .join(" ")
    .toLowerCase();
}

function afterCursor(at: Date, id: string, cursor: LogCursor | null): boolean {
  if (!cursor) return true;
  const cursorMs = Date.parse(cursor.at);
  const ms = at.getTime();
  if (ms < cursorMs) return true;
  if (ms > cursorMs) return false;
  return id < cursor.id;
}

export function auditRowMatches(row: AuditRow, filter: Omit<AuditListFilter, "limit">): boolean {
  if (filter.actor) {
    const needle = filter.actor.toLowerCase();
    const actorId = (row.actorId || "").toLowerCase();
    const actorEmail = (row.actorEmail || "").toLowerCase();
    if (actorId !== needle && actorEmail !== needle && !actorEmail.includes(needle)) return false;
  }
  if (filter.action && normalizeCode(row.action) !== normalizeCode(filter.action)) return false;
  if (filter.target) {
    const needle = filter.target.toLowerCase();
    const target = (row.target || "").toLowerCase();
    const userId = String(row.detail?.userId ?? "").toLowerCase();
    const orgId = String(row.detail?.organisationId ?? "").toLowerCase();
    const orgSlug = String(row.detail?.slug ?? "").toLowerCase();
    if (
      target !== needle &&
      !target.includes(needle) &&
      userId !== needle &&
      orgId !== needle &&
      orgSlug !== needle
    ) {
      return false;
    }
  }
  if (filter.from && row.createdAt < filter.from) return false;
  if (filter.to && row.createdAt >= filter.to) return false;
  if (filter.q) {
    const q = filter.q.toLowerCase();
    if (
      !hay([row.actorEmail, row.action, row.target, row.requestId, row.detail, row.ip]).includes(q)
    ) {
      return false;
    }
  }
  return afterCursor(row.createdAt, row.id, filter.cursor);
}

export function emailRowMatches(
  row: {
    id: string;
    toEmail: string;
    fromEmail: string | null;
    subject: string;
    template: string;
    status: string;
    error: string | null;
    sentAt: Date;
  },
  filter: Omit<EmailListFilter, "limit">,
): boolean {
  if (filter.status) {
    const want = normalizeCode(filter.status);
    const got = normalizeCode(row.status);
    if (want !== "all" && want !== got && !got.endsWith("." + want)) return false;
  }
  if (filter.to) {
    const needle = filter.to.toLowerCase();
    if (row.toEmail.toLowerCase() !== needle && !row.toEmail.toLowerCase().includes(needle)) {
      return false;
    }
  }
  if (filter.from && row.sentAt < filter.from) return false;
  if (filter.toDate && row.sentAt >= filter.toDate) return false;
  if (filter.q) {
    const q = filter.q.toLowerCase();
    if (
      !hay([row.toEmail, row.fromEmail, row.subject, row.template, row.status, row.error]).includes(
        q,
      )
    ) {
      return false;
    }
  }
  return afterCursor(row.sentAt, row.id, filter.cursor);
}

export function pageRows<T extends { id: string }>(
  rows: T[],
  limit: number,
): { rows: T[]; nextCursor: string | null } {
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1] as (T & { createdAt?: Date; sentAt?: Date }) | undefined;
  const at = last?.createdAt ?? last?.sentAt;
  return {
    rows: page,
    nextCursor: hasMore && last && at ? encodeLogCursor(at, last.id) : null,
  };
}

/**
 * One cell. Spreadsheets run a cell that starts like a formula, and people choose their own names,
 * so those start with a quote mark, which a spreadsheet reads as "this is text".
 */
export function csvCell(value: unknown): string {
  let s = value == null ? "" : String(value);
  if (typeof value !== "number" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export const toCsv = (header: string[], rows: unknown[][]): string =>
  [header.join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\r\n");

export function auditCsv(rows: AuditRow[]): string {
  const header = [
    "time",
    "actor_email",
    "actor_id",
    "action",
    "target",
    "ip",
    "request_id",
    "detail",
  ];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        csvCell(row.createdAt.toISOString()),
        csvCell(row.actorEmail),
        csvCell(row.actorId),
        csvCell(row.action),
        csvCell(row.target),
        csvCell(row.ip),
        csvCell(row.requestId),
        csvCell(row.detail ? JSON.stringify(row.detail) : ""),
      ].join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}

export function emailCsv(
  rows: {
    sentAt: Date;
    toEmail: string;
    fromEmail: string | null;
    subject: string;
    template: string;
    status: string;
    error: string | null;
    resendId: string | null;
  }[],
): string {
  const header = ["time", "to", "from", "subject", "template", "status", "error", "resend_id"];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        csvCell(row.sentAt.toISOString()),
        csvCell(row.toEmail),
        csvCell(row.fromEmail),
        csvCell(row.subject),
        csvCell(row.template),
        csvCell(row.status),
        csvCell(row.error),
        csvCell(row.resendId),
      ].join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}

export function filterSummary(filter: AuditListFilter | EmailListFilter): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(filter)) {
    if (key === "cursor" || key === "limit") continue;
    if (value instanceof Date) out[key] = value.toISOString();
    else if (typeof value === "string" && value) out[key] = value;
  }
  return out;
}

export function inviteIdFromMeta(meta: Record<string, unknown> | null | undefined): string | null {
  const id = meta?.inviteId;
  return typeof id === "string" && id.trim() ? id.trim() : null;
}
