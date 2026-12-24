import type { Sql } from "./db";
import { errorFields, log } from "./observability";

/** Controls staff change while the service is running: flags, notices and maintenance mode. */

export interface Flag {
  key: string;
  description: string;
  enabled: boolean;
  organisations: string[];
  levels: string[];
  percentage: number | null;
  updatedAt: string;
  updatedBy: string | null;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export async function listFlags(sql: Sql): Promise<Flag[]> {
  const rows = await sql.query(`SELECT * FROM feature_flag ORDER BY key`);
  return rows.map((r) => ({
    key: String(r.key),
    description: String(r.description),
    enabled: Boolean(r.enabled),
    organisations: (r.organisations as string[]) ?? [],
    levels: (r.levels as string[]) ?? [],
    percentage: (r.percentage as number | null) ?? null,
    updatedAt: iso(r.updated_at)!,
    updatedBy: (r.updated_by as string | null) ?? null,
  }));
}

/** 0 to 99, the same every time for this person and this flag, and unrelated between flags. */
export async function bucket(key: string, userId: string): Promise<number> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${key}:${userId}`),
  );
  return new DataView(digest).getUint32(0) % 100;
}

export async function flagIsOn(
  flag: Pick<Flag, "key" | "enabled" | "organisations" | "levels" | "percentage">,
  who: { id: string; orgs: string[]; level: string | null },
): Promise<boolean> {
  if (!flag.enabled) return false;
  if (!flag.organisations.length && !flag.levels.length && flag.percentage === null) return true;
  if (who.orgs.some((id) => flag.organisations.includes(id))) return true;
  if (who.level && flag.levels.includes(who.level)) return true;
  return flag.percentage !== null && (await bucket(flag.key, who.id)) < flag.percentage;
}

export async function flagsFor(
  sql: Sql,
  who: Parameters<typeof flagIsOn>[1],
): Promise<Record<string, boolean>> {
  const flags = await listFlags(sql);
  return Object.fromEntries(
    await Promise.all(flags.map(async (f) => [f.key, await flagIsOn(f, who)] as const)),
  );
}

export const NOTICE_KINDS = ["info", "warning", "incident"] as const;
export const NOTICE_AUDIENCES = ["everyone", "sign-in", "signed-in", "staff"] as const;
export interface Notice {
  id: string;
  kind: (typeof NOTICE_KINDS)[number];
  message: string;
  link: string | null;
  audience: (typeof NOTICE_AUDIENCES)[number];
  organisationId: string | null;
  startsAt: string;
  endsAt: string | null;
}
export const toNotice = (r: Record<string, unknown>): Notice => ({
  id: String(r.id),
  kind: r.kind as Notice["kind"],
  message: String(r.message),
  link: (r.link as string | null) ?? null,
  audience: r.audience as Notice["audience"],
  organisationId: (r.organisation_id as string | null) ?? null,
  startsAt: iso(r.starts_at)!,
  endsAt: iso(r.ends_at),
});

export interface Maintenance {
  message: string;
  startsAt: string;
  endsAt: string | null;
}
const isLive = (m: Maintenance, now = Date.now()) =>
  Date.parse(m.startsAt) <= now && (!m.endsAt || Date.parse(m.endsAt) > now);

export async function getMaintenance(sql: Sql): Promise<Maintenance | null> {
  const [row] = await sql.query(`SELECT value FROM platform_setting WHERE key = 'maintenance'`);
  return (row?.value as Maintenance | null) ?? null;
}

/** The message to show when only staff may sign in, or null. Fails open. */
export async function maintenanceMessage(sql: Sql): Promise<string | null> {
  try {
    const found = await getMaintenance(sql);
    return found && isLive(found) ? found.message : null;
  } catch (error) {
    log("error", "maintenance_check_failed", errorFields(error));
    return null;
  }
}

/** What pages should show right now, the most serious first. A failure shows nothing. */
export async function liveNotices(sql: Sql): Promise<Notice[]> {
  try {
    const [rows, maintenance] = await Promise.all([
      sql.query(
        `SELECT * FROM notice WHERE starts_at <= now() AND (ends_at IS NULL OR ends_at > now())
         ORDER BY array_position(ARRAY['incident', 'warning', 'info'], kind), starts_at DESC LIMIT 20`,
      ),
      getMaintenance(sql),
    ]);
    const notices = rows.map(toNotice);
    if (maintenance && isLive(maintenance)) {
      notices.unshift({
        id: "maintenance",
        kind: "incident",
        message: maintenance.message,
        link: null,
        audience: "everyone",
        organisationId: null,
        startsAt: maintenance.startsAt,
        endsAt: maintenance.endsAt,
      });
    }
    return notices;
  } catch (error) {
    log("error", "notices_failed", errorFields(error));
    return [];
  }
}

/** Notices for one page. No viewer: a signed-out page. */
export const noticesFor = (
  all: Notice[] | undefined,
  viewer: { isStaff: boolean; orgs: { id: string }[] } | null,
) =>
  (all ?? []).filter((n) => {
    if (n.organisationId && !viewer?.orgs.some((o) => o.id === n.organisationId)) return false;
    if (n.audience === "everyone") return true;
    if (n.audience === "sign-in") return !viewer;
    if (n.audience === "signed-in") return Boolean(viewer);
    return Boolean(viewer?.isStaff);
  });
