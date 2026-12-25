import { type AccessStore, normalizeEmail } from "../access";
import type { Auth } from "../auth";
import type { Sql } from "../db";
import { log } from "../observability";
import { endUserSessions } from "../sessions";
import { isOrgRuleError, makeExternal, type OrgRole, STAFF_SQL } from "./core";
import { assertSeats } from "./seats";

/**
 * Keeps an organisation's people in step with a list it keeps somewhere else. Every source (SCIM,
 * Google Workspace, Microsoft 365, a school information system) ends up as rows in directory_*,
 * and `plan` compares those with who is here. A preview is the same plan, not carried out.
 */
export type DirectorySource = "scim" | "google" | "microsoft" | "wonde";

export const SOURCES: Record<DirectorySource, string> = {
  scim: "SCIM",
  google: "Google Workspace",
  microsoft: "Microsoft 365",
  wonde: "Wonde",
};

/** Someone on the list, as the source describes them. */
export interface Listed {
  externalId: string | null;
  email: string;
  name: string | null;
  active: boolean;
  /** Names of the groups they are in. */
  groups: string[];
}

export type SkipReason = "owner" | "staff" | "domain" | "seats" | "closed" | "disabled";
export const SKIPPED: Record<SkipReason, string> = {
  owner: "is an owner, so only another owner can remove them",
  staff: "works for LifeSmart",
  domain: "has an address at a domain you have not proven",
  seats: "does not fit in the seats you have",
  closed: "closed their account",
  disabled: "has an account LifeSmart has disabled",
};

/** What a sync did, or would do. Email addresses, because that is what an admin recognises. */
export interface Changes {
  add: string[];
  remove: string[];
  toAdmin: string[];
  toMember: string[];
  skipped: { email: string; reason: SkipReason }[];
  /** Changes still to come: a sync does a limited number at a time. */
  left?: number;
}
export const countChanges = (c: Partial<Changes>) =>
  (c.add?.length ?? 0) +
  (c.remove?.length ?? 0) +
  (c.toAdmin?.length ?? 0) +
  (c.toMember?.length ?? 0);

export interface DirectoryDeps {
  sql: Sql;
  access: AccessStore;
  auth: Auth;
}

type Step = {
  kind: "add" | "remove" | "toAdmin" | "toMember";
  email: string;
  name: string | null;
} & {
  personId: string | null;
  userId: string | null;
  role: OrgRole;
};
interface Plan {
  steps: Step[];
  skipped: Changes["skipped"];
  /** People here now because of this list. */
  managed: number;
}

/** Each new account takes about 15 queries, and one Worker run may make 1,000. */
const STEPS_PER_RUN = 40;

/** Whether an organisation's list vouches for this address, so an account may be made for it. */
export async function directoryKnows(sql: Sql, email: string): Promise<boolean> {
  const [row] = await sql.query(
    `SELECT 1 FROM directory_person p
     JOIN organisation o ON o.id = p.organisation_id AND o.status = 'active'
     JOIN organisation_domain d ON d.organisation_id = o.id AND d.verified_at IS NOT NULL
       AND d.domain = split_part(lower(p.email), '@', 2)
     WHERE lower(p.email) = $1 AND p.active LIMIT 1`,
    [normalizeEmail(email)],
  );
  return Boolean(row);
}

/** The list as it is stored now. */
async function stored(
  sql: Sql,
  orgId: string,
  only?: string[],
): Promise<(Listed & { id: string })[]> {
  const rows = await sql.query(
    `SELECT p.*, ARRAY(SELECT g.name FROM directory_group_person m
       JOIN directory_group g ON g.id = m.group_id WHERE m.person_id = p.id) AS groups
     FROM directory_person p WHERE p.organisation_id = $1 AND ($2::text[] IS NULL OR p.id = ANY($2))
     ORDER BY lower(p.email)`,
    [orgId, only ?? null],
  );
  return rows.map((r) => ({
    id: String(r.id),
    externalId: (r.external_id as string | null) ?? null,
    email: String(r.email),
    name: (r.name as string | null) ?? null,
    active: Boolean(r.active),
    groups: r.groups as string[],
  }));
}

/** Compares a list with who is here. Changes nothing. */
export async function plan(
  sql: Sql,
  orgId: string,
  list: Listed[],
  /** The list is everyone: people it no longer mentions should go. */
  whole = false,
): Promise<Plan> {
  const emails = list.map((p) => normalizeEmail(p.email));
  const [known, accounts, members, domains, adminGroups] = await Promise.all([
    sql.query(
      `SELECT id, lower(email) AS email, external_id, user_id, active, closed_at IS NOT NULL AS closed
       FROM directory_person WHERE organisation_id = $1`,
      [orgId],
    ),
    sql.query(
      `SELECT u.id, lower(u.email) AS email, ${STAFF_SQL} AS staff,
         coalesce(u.banned, false) AS banned
       FROM "user" u WHERE lower(u.email) = ANY($1)
          OR u.id IN (SELECT user_id FROM directory_person WHERE organisation_id = $2)`,
      [emails, orgId],
    ),
    sql.query(`SELECT user_id, role FROM organisation_member WHERE organisation_id = $1`, [orgId]),
    sql.query(
      `SELECT domain FROM organisation_domain WHERE organisation_id = $1 AND verified_at IS NOT NULL`,
      [orgId],
    ),
    sql.query(
      `SELECT lower(name) AS name FROM directory_group WHERE organisation_id = $1 AND role = 'admin'`,
      [orgId],
    ),
  ]);
  const roles = new Map(members.map((m) => [String(m.user_id), m.role as OrgRole]));
  const proven = new Set(domains.map((d) => String(d.domain)));
  const giveAdmin = new Set(adminGroups.map((g) => String(g.name)));
  const byId = new Map(accounts.map((a) => [String(a.id), a]));
  const byEmail = new Map(accounts.map((a) => [String(a.email), a]));
  const out: Plan = { steps: [], skipped: [], managed: 0 };
  const mentioned = new Set<string>();

  const look = (email: string, externalId: string | null) => {
    const person =
      known.find((k) => externalId && k.external_id === externalId) ??
      known.find((k) => k.email === email);
    if (person) mentioned.add(String(person.id));
    // The link made first time round survives a change of address.
    const account =
      (person?.user_id ? byId.get(String(person.user_id)) : undefined) ?? byEmail.get(email);
    return { person, account, role: account ? roles.get(String(account.id)) : undefined };
  };
  const step = (
    kind: Step["kind"],
    p: { email: string; name: string | null },
    found: ReturnType<typeof look>,
    role: OrgRole,
  ) =>
    out.steps.push({
      kind,
      email: p.email,
      name: p.name,
      personId: found.person ? String(found.person.id) : null,
      userId: found.account ? String(found.account.id) : null,
      role,
    });
  const leave = (p: { email: string; name: string | null }, found: ReturnType<typeof look>) => {
    if (!found.role) return;
    if (found.role === "owner") out.skipped.push({ email: p.email, reason: "owner" });
    else step("remove", p, found, "member");
  };

  for (const p of list) {
    const email = normalizeEmail(p.email);
    const found = look(email, p.externalId);
    if (found.role && found.person?.active) out.managed += 1;
    if (!p.active) {
      leave({ ...p, email }, found);
      continue;
    }
    const skip = (reason: SkipReason) => out.skipped.push({ email, reason });
    const role: OrgRole = p.groups.some((g) => giveAdmin.has(g.toLowerCase())) ? "admin" : "member";
    if (!found.role) {
      if (found.account?.staff) skip("staff");
      else if (!proven.has(email.split("@")[1] ?? "")) skip("domain");
      else if (found.account?.banned) skip("disabled");
      else if (!found.account && found.person?.closed) skip("closed");
      else step("add", { ...p, email }, found, role);
      continue;
    }
    if (found.role === "member" && role === "admin") step("toAdmin", { ...p, email }, found, role);
    // Admins chosen by hand stay admins until a group here says who the admins are.
    if (found.role === "admin" && role === "member" && giveAdmin.size) {
      step("toMember", { ...p, email }, found, role);
    }
  }
  if (whole) {
    for (const person of known) {
      if (mentioned.has(String(person.id)) || !person.active) continue;
      const email = String(person.email);
      const found = look(email, null);
      if (found.role) out.managed += 1;
      leave({ email, name: null }, found);
    }
  }
  return out;
}

const summary = (steps: Pick<Step, "kind" | "email">[], skipped: Changes["skipped"]): Changes => {
  const of = (kind: Step["kind"]) => steps.filter((s) => s.kind === kind).map((s) => s.email);
  return {
    add: of("add"),
    remove: of("remove"),
    toAdmin: of("toAdmin"),
    toMember: of("toMember"),
    skipped,
  };
};
export const describePlan = (p: Plan) => summary(p.steps, p.skipped);

/** Makes who is here match the stored list. Safe to stop half way and run again. */
export async function reconcile(
  deps: DirectoryDeps,
  orgId: string,
  only?: string[],
): Promise<Changes> {
  const { sql } = deps;
  const list = await stored(sql, orgId, only);
  const { steps, skipped } = await plan(sql, orgId, list);
  const now = steps.slice(0, STEPS_PER_RUN);
  const done: Step[] = [];
  for (const step of now) {
    try {
      await carryOut(deps, orgId, step);
      done.push(step);
    } catch (error) {
      if (!isOrgRuleError(error)) throw error;
      skipped.push({ email: step.email, reason: "seats" });
    }
  }
  await linkAccounts(sql, orgId);
  await fillGroups(sql, orgId);
  if (done.length) log("info", "directory.applied", { organisation: orgId, changes: done.length });
  return { ...summary(done, skipped), left: steps.length - now.length };
}

async function carryOut({ sql, access, auth }: DirectoryDeps, orgId: string, step: Step) {
  const record = (action: string, detail: Record<string, unknown> = {}) =>
    access.audit({
      actorId: null,
      actorEmail: null,
      action,
      target: step.email,
      detail: { organisationId: orgId, userId: step.userId, via: "directory", ...detail },
    });
  if (step.kind === "add") {
    // Joining this way answers any invitation, which would otherwise hold a second seat.
    await sql.query(
      `UPDATE invite SET accepted_at = now() WHERE organisation_id = $1 AND lower(email) = $2
         AND accepted_at IS NULL AND revoked_at IS NULL`,
      [orgId, step.email],
    );
    if (step.userId) await makeExternal(access.orgs, step.userId);
    else {
      const user = await auth.api.createListedUser({
        body: { email: step.email, name: step.name ?? step.email.split("@")[0]! },
      });
      step.userId = user.id;
    }
    await access.orgs.addMember(orgId, step.userId, step.role, null);
    return record("org.member.added", { role: step.role });
  }
  const userId = step.userId!;
  if (step.kind === "remove") {
    await access.orgs.removeMember(orgId, userId);
    // Every app hears about this, so they are out everywhere and not only here.
    await endUserSessions(auth, userId);
    return record("org.member.removed");
  }
  if (step.kind === "toAdmin") {
    const org = await access.orgs.get(orgId);
    // Admins can open every tool, which can take seats on ones shared with only some people.
    const added = (org?.entitlements ?? [])
      .filter((e) => e.restricted)
      .map((e) => ({ toolId: e.toolId, users: [userId] }));
    if (org) await assertSeats(sql, org, added);
  }
  await access.orgs.setMemberRole(orgId, userId, step.role);
  return record("org.member.role", { role: step.role });
}

const linkAccounts = (sql: Sql, orgId: string) =>
  sql.query(
    `UPDATE directory_person p SET user_id = u.id, closed_at = NULL FROM "user" u
     WHERE p.organisation_id = $1 AND p.user_id IS NULL AND lower(u.email) = lower(p.email)
       AND EXISTS (SELECT 1 FROM organisation_member m
                   WHERE m.organisation_id = $1 AND m.user_id = u.id)`,
    [orgId],
  );

/** Copies each linked group's people across. People added by hand, who are not on the list, stay. */
const fillGroups = (sql: Sql, orgId: string) =>
  sql.transaction([
    {
      text: `DELETE FROM organisation_group_member m USING directory_person p
             WHERE m.organisation_id = $1 AND p.organisation_id = $1 AND p.user_id = m.user_id
               AND m.group_id IN (SELECT group_id FROM directory_group WHERE organisation_id = $1)
               AND NOT EXISTS (
                 SELECT 1 FROM directory_group_person gp JOIN directory_group g ON g.id = gp.group_id
                 WHERE gp.person_id = p.id AND g.group_id = m.group_id)`,
      params: [orgId],
    },
    {
      text: `INSERT INTO organisation_group_member (group_id, organisation_id, user_id)
             SELECT DISTINCT g.group_id, m.organisation_id, m.user_id
             FROM directory_group g
             JOIN directory_group_person gp ON gp.group_id = g.id
             JOIN directory_person p ON p.id = gp.person_id AND p.active
             JOIN organisation_member m ON m.organisation_id = $1 AND m.user_id = p.user_id
             WHERE g.organisation_id = $1 AND g.group_id IS NOT NULL ON CONFLICT DO NOTHING`,
      params: [orgId],
    },
  ]);

/** Replaces the stored list with a freshly fetched one. People it no longer mentions are off. */
export async function storeList(sql: Sql, orgId: string, list: Listed[], groups: string[]) {
  const people = JSON.stringify(list.map((p) => ({ ...p, email: normalizeEmail(p.email) })));
  await sql.transaction([
    {
      // An address can change while the person stays the same.
      text: `UPDATE directory_person p SET email = l.email, updated_at = now()
             FROM jsonb_to_recordset($2::jsonb) AS l ("externalId" text, email text)
             WHERE p.organisation_id = $1 AND p.external_id = l."externalId"
               AND lower(p.email) <> l.email
               AND NOT EXISTS (SELECT 1 FROM directory_person x
                               WHERE x.organisation_id = $1 AND lower(x.email) = l.email)`,
      params: [orgId, people],
    },
    {
      text: `INSERT INTO directory_person (id, organisation_id, external_id, email, name, active)
             SELECT gen_random_uuid()::text, $1, l."externalId", l.email, l.name, l.active
             FROM jsonb_to_recordset($2::jsonb)
               AS l ("externalId" text, email text, name text, active boolean)
             ON CONFLICT (organisation_id, lower(email)) DO UPDATE
               SET external_id = EXCLUDED.external_id, name = EXCLUDED.name,
                   active = EXCLUDED.active, updated_at = now()`,
      params: [orgId, people],
    },
    {
      text: `UPDATE directory_person SET active = false, updated_at = now()
             WHERE organisation_id = $1 AND active AND lower(email) <> ALL($2::text[])`,
      params: [orgId, list.map((p) => normalizeEmail(p.email))],
    },
    {
      text: `INSERT INTO directory_group (id, organisation_id, name)
             SELECT gen_random_uuid()::text, $1, n FROM unnest($2::text[]) n ON CONFLICT DO NOTHING`,
      params: [orgId, groups],
    },
    {
      text: `DELETE FROM directory_group WHERE organisation_id = $1
             AND lower(name) NOT IN (SELECT lower(n) FROM unnest($2::text[]) n)`,
      params: [orgId, groups],
    },
    {
      text: `DELETE FROM directory_group_person WHERE group_id IN
               (SELECT id FROM directory_group WHERE organisation_id = $1)`,
      params: [orgId],
    },
    {
      text: `INSERT INTO directory_group_person (group_id, person_id)
             SELECT DISTINCT g.id, p.id
             FROM jsonb_to_recordset($2::jsonb) AS l (email text, groups jsonb)
             CROSS JOIN LATERAL jsonb_array_elements_text(l.groups) n
             JOIN directory_group g ON g.organisation_id = $1 AND lower(g.name) = lower(n)
             JOIN directory_person p ON p.organisation_id = $1 AND lower(p.email) = l.email`,
      params: [orgId, people],
    },
  ]);
}

/** Everything the portal shows about an organisation's directory. */
export interface DirectoryView {
  source: DirectorySource;
  automatic: boolean;
  config: Record<string, unknown>;
  lastSyncAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  people: number;
  groups: {
    id: string;
    name: string;
    people: number;
    role: "admin" | null;
    groupId: string | null;
  }[];
  runs: {
    id: string;
    status: "waiting" | "done" | "failed" | "dropped";
    changes: Partial<Changes>;
    message: string | null;
    at: string;
  }[];
}

const at = (value: unknown) => (value ? new Date(value as string).toISOString() : null);

export async function directoryOf(sql: Sql, orgId: string): Promise<DirectoryView | null> {
  const [[row], groups, runs] = await Promise.all([
    sql.query(
      `SELECT d.*, (SELECT count(*) FROM directory_person p
         WHERE p.organisation_id = d.organisation_id AND p.active)::int AS people
       FROM organisation_directory d WHERE d.organisation_id = $1`,
      [orgId],
    ),
    sql.query(
      `SELECT g.id, g.name, g.role, g.group_id, (SELECT count(*) FROM directory_group_person p
         WHERE p.group_id = g.id)::int AS people
       FROM directory_group g WHERE g.organisation_id = $1 ORDER BY lower(g.name)`,
      [orgId],
    ),
    sql.query(
      `SELECT id, status, changes, message, created_at FROM directory_run
       WHERE organisation_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [orgId],
    ),
  ]);
  if (!row) return null;
  return {
    source: row.source as DirectorySource,
    automatic: Boolean(row.automatic),
    config: (row.config ?? {}) as Record<string, unknown>,
    lastSyncAt: at(row.last_sync_at),
    lastError: (row.last_error as string | null) ?? null,
    lastErrorAt: at(row.last_error_at),
    people: Number(row.people),
    groups: groups.map((g) => ({
      id: String(g.id),
      name: String(g.name),
      people: Number(g.people),
      role: (g.role as "admin" | null) ?? null,
      groupId: (g.group_id as string | null) ?? null,
    })),
    runs: runs.map((r) => ({
      id: String(r.id),
      status: r.status as "done",
      changes: (r.changes ?? {}) as Partial<Changes>,
      message: (r.message as string | null) ?? null,
      at: at(r.created_at)!,
    })),
  };
}

export async function recordRun(
  sql: Sql,
  orgId: string,
  run: {
    status: "waiting" | "done" | "failed";
    changes?: Partial<Changes>;
    message?: string | null;
    snapshot?: { people: Listed[]; groups: string[] };
  },
) {
  const id = crypto.randomUUID();
  await sql.query(
    `INSERT INTO directory_run (id, organisation_id, status, changes, message, snapshot)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb)`,
    [
      id,
      orgId,
      run.status,
      JSON.stringify(run.changes ?? {}),
      run.message ?? null,
      run.snapshot ? JSON.stringify(run.snapshot) : null,
    ],
  );
  return id;
}
