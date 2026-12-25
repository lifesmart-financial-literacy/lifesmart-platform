import { t } from "../i18n";
import type { Sql } from "../db";
import { OrgRuleError, toolLabel, type OrgEntitlement } from "./core";
import { isEntitlementActive } from "../../../../packages/permissions/src/index";

export interface Usage {
  toolId: string;
  users: string[];
}

/** Everyone who holds a seat for each tool. */
export async function seatUsers(sql: Sql, orgId: string): Promise<Map<string, string[]>> {
  const rows = await sql.query(
    `SELECT tool_id, array_agg(user_id) AS users FROM organisation_tool_user
     WHERE organisation_id = $1 GROUP BY tool_id`,
    [orgId],
  );
  return new Map(rows.map((r) => [String(r.tool_id), r.users as string[]]));
}

/** Seats used per tool for several organisations at once. */
export async function seatCounts(sql: Sql, orgIds: string[]) {
  if (!orgIds.length) return [];
  const rows = await sql.query(
    `SELECT e.organisation_id, e.tool_id, e.seats, e.status, e.ends_at, e.grace_days,
       (SELECT count(*) FROM organisation_tool_user u
        WHERE u.organisation_id = e.organisation_id AND u.tool_id = e.tool_id)::int AS used
     FROM organisation_entitlement e WHERE e.organisation_id = ANY($1)
     ORDER BY e.organisation_id, e.tool_id`,
    [orgIds],
  );
  return rows.map((r) => ({
    organisationId: String(r.organisation_id),
    toolId: String(r.tool_id),
    seats: r.seats == null ? null : Number(r.seats),
    status: String(r.status),
    endsAt: r.ends_at ? new Date(r.ends_at as string).toISOString() : null,
    used: Number(r.used),
  }));
}

export type SeatState = "ok" | "low" | "full" | "over";
export function seatState(used: number, seats: number | null): SeatState {
  if (seats == null) return "ok";
  if (used > seats) return "over";
  if (used === seats) return "full";
  return used >= seats * 0.8 ? "low" : "ok";
}

/**
 * Stops a change that would give more people a tool than it has seats. A cap lowered below what is
 * already used takes nothing from anyone: it only stops new people until there is room again.
 */
export async function assertSeats(
  sql: Sql,
  org: { id: string; entitlements: OrgEntitlement[] },
  added: { toolId: string; users: string[] }[],
) {
  const capped = org.entitlements.filter((e) => e.seats != null && isEntitlementActive(e));
  if (!added.some((a) => capped.some((e) => e.toolId === a.toolId))) return;
  const current = await seatUsers(sql, org.id);
  for (const { toolId, users } of added) {
    const seats = capped.find((e) => e.toolId === toolId)?.seats;
    if (seats == null) continue;
    const have = new Set(current.get(toolId));
    const total = new Set([...have, ...users]).size;
    if (total > have.size && total > seats) {
      throw new OrgRuleError(
        "SEAT_LIMIT",
        t`${toolLabel(toolId)} has ${seats} seats and this would need ${total}. Ask for more seats, or choose fewer people.`,
      );
    }
  }
}
