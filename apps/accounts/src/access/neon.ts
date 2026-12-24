import type { AccessStore } from "./types";
import type { Env } from "../env";
import { type NeonTools, type Row, toInvite } from "./shared";
import { connect } from "../db";
import { neonInvites } from "./neon-invites";
import { neonRecords } from "./neon-records";
import { neonRoles } from "./neon-roles";
import { sqlOrgStore } from "../orgs";

export function neonAccessStore(env: Env): AccessStore {
  const sql = connect(env);
  const orgs = sqlOrgStore((q, p) => sql.query(q, p ?? []) as Promise<Record<string, unknown>[]>);
  const one = async (q: string, p: unknown[]) => {
    const rows = (await sql.query(q, p)) as Row[];
    return rows[0] ? toInvite(rows[0]) : null;
  };
  const tools: NeonTools = { env, sql, orgs, one };
  return { orgs, ...neonInvites(tools), ...neonRecords(tools), ...neonRoles(tools) };
}
