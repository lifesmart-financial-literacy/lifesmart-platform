/**
 * Marketing enquiry counts from the marketing site's D1 `enquiries` table. Aggregate SQL only:
 * no name, email, phone, organisation or message ever leaves this module.
 */
import type { EnquiryCounts } from "./types";

export async function enquiryCounts(
  db: D1Database,
  win: { from: string; to: string; prevFrom: string; prevTo: string; days: string[] },
): Promise<EnquiryCounts> {
  const start = `${win.from}T00:00:00.000Z`;
  const end = `${win.to}T23:59:59.999Z`;
  const [grouped, prev, days, sources] = await db.batch([
    db
      .prepare(
        `SELECT path, org_type, status, flagged, COUNT(*) AS n FROM enquiries
         WHERE created_at >= ?1 AND created_at <= ?2 GROUP BY path, org_type, status, flagged`,
      )
      .bind(start, end),
    db
      .prepare(`SELECT COUNT(*) AS n FROM enquiries WHERE created_at >= ?1 AND created_at <= ?2`)
      .bind(`${win.prevFrom}T00:00:00.000Z`, `${win.prevTo}T23:59:59.999Z`),
    db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS n FROM enquiries
         WHERE created_at >= ?1 AND created_at <= ?2 GROUP BY d ORDER BY d`,
      )
      .bind(start, end),
    db
      .prepare(
        `SELECT COALESCE(NULLIF(source, ''), '(direct)') AS s, COUNT(*) AS n FROM enquiries
         WHERE created_at >= ?1 AND created_at <= ?2 GROUP BY s ORDER BY n DESC LIMIT 8`,
      )
      .bind(start, end),
  ]);
  const out: EnquiryCounts = {
    total: 0,
    previous: Number((prev!.results?.[0] as { n?: number } | undefined)?.n ?? 0),
    quote: 0,
    signup: 0,
    byOrg: { school: 0, business: 0, charity: 0 },
    byStatus: { new: 0, contacted: 0, won: 0, closed: 0 },
    flagged: 0,
    byDay: [],
    bySource: [],
  };
  for (const r of (grouped!.results ?? []) as {
    path: string;
    org_type: string;
    status: string;
    flagged: number;
    n: number;
  }[]) {
    const n = Number(r.n) || 0;
    out.total += n;
    if (r.path === "quote") out.quote += n;
    if (r.path === "signup") out.signup += n;
    if (r.org_type in out.byOrg) out.byOrg[r.org_type as keyof EnquiryCounts["byOrg"]] += n;
    if (r.status in out.byStatus) out.byStatus[r.status as keyof EnquiryCounts["byStatus"]] += n;
    if (Number(r.flagged) === 1) out.flagged += n;
  }
  const byDay = new Map(
    ((days!.results ?? []) as { d: string; n: number }[]).map((r) => [r.d, Number(r.n) || 0]),
  );
  out.byDay = win.days.map((date) => ({ date, count: byDay.get(date) ?? 0 }));
  out.bySource = ((sources!.results ?? []) as { s: string; n: number }[]).map((r) => ({
    path: safePath(r.s),
    count: Number(r.n) || 0,
  }));
  return out;
}

/** Keep only a site path; anything else (a full URL, an email) collapses to "(other)". */
export function safePath(value: string): string {
  if (value === "(direct)") return value;
  const path = value.split("?")[0]!.split("#")[0]!;
  if (!/^\/[a-z0-9/_-]{0,80}$/i.test(path)) return "(other)";
  return path;
}
