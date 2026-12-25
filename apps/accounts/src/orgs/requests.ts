import { t } from "../i18n";
import type { AccessStore } from "../access";
import type { Sql } from "../db";
import { changeToolSeats } from "../billing/actions";
import { emailEnabled, sendAndLogMail } from "../email";
import { wordedMail } from "../email-wording";
import type { Env } from "../env";
import { isEntitlementActive } from "../../../../packages/permissions/src/index";
import { lastDay, OrgRuleError, toolLabel } from "./core";
import type { Actor } from "./people";
import { lifesmartContacts } from "./people";
import { assertSeats } from "./seats";

type Deps = { env: Env; sql: Sql; access: AccessStore; fetch: typeof fetch };
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

// ---- Someone asking for a tool

export interface AccessRequest {
  id: string;
  userId: string;
  name: string | null;
  email: string;
  organisationId: string | null;
  organisationName: string | null;
  appId: string;
  appName: string;
  toolId: string | null;
  reason: string | null;
  status: "waiting" | "approved" | "denied";
  reply: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
}

const toAccessRequest = (r: Record<string, unknown>): AccessRequest => ({
  id: String(r.id),
  userId: String(r.user_id),
  name: (r.user_name as string | null) || null,
  email: String(r.email),
  organisationId: (r.organisation_id as string | null) ?? null,
  organisationName: (r.organisation_name as string | null) ?? null,
  appId: String(r.app_id),
  appName: String(r.app_name),
  toolId: (r.tool_id as string | null) ?? null,
  reason: (r.reason as string | null) ?? null,
  status: r.status as AccessRequest["status"],
  reply: (r.reply as string | null) ?? null,
  decidedBy: (r.decided_by as string | null) ?? null,
  decidedAt: iso(r.decided_at),
  createdAt: iso(r.created_at)!,
});

/** Waiting ones first, then recent answers. Null organisations: everything, for staff. */
export async function listAccessRequests(sql: Sql, organisationIds: string[] | null) {
  const rows = await sql.query(
    `SELECT r.*, u.name AS user_name, u.email, o.name AS organisation_name FROM access_request r
     JOIN "user" u ON u.id = r.user_id LEFT JOIN organisation o ON o.id = r.organisation_id
     WHERE $1::text[] IS NULL OR r.organisation_id = ANY($1)
     ORDER BY r.status = 'waiting' DESC, r.created_at DESC LIMIT 200`,
    [organisationIds],
  );
  return rows.map(toAccessRequest);
}

/** False when the same person is already waiting for the same tool. */
export async function saveAccessRequest(
  sql: Sql,
  r: Pick<AccessRequest, "userId" | "organisationId" | "appId" | "appName" | "toolId" | "reason">,
): Promise<boolean> {
  const [waiting] = await sql.query(
    `SELECT 1 AS yes FROM access_request WHERE user_id = $1 AND app_id = $2 AND status = 'waiting'`,
    [r.userId, r.appId],
  );
  if (waiting) return false;
  await sql.query(
    `INSERT INTO access_request (id, user_id, organisation_id, app_id, app_name, tool_id, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
    [crypto.randomUUID(), r.userId, r.organisationId, r.appId, r.appName, r.toolId, r.reason],
  );
  return true;
}

/** Says yes or no. Yes gives them the tool there and then. */
export async function decideAccess(
  deps: Deps,
  actor: Actor,
  id: string,
  answer: { approve: boolean; reply: string | null; organisationId?: string },
  ip: string | null,
) {
  const { sql, access, env } = deps;
  const [row] = await sql.query(
    `SELECT r.*, u.name AS user_name, u.email, o.name AS organisation_name FROM access_request r
     JOIN "user" u ON u.id = r.user_id LEFT JOIN organisation o ON o.id = r.organisation_id
     WHERE r.id = $1 AND r.status = 'waiting' AND ($2::text IS NULL OR r.organisation_id = $2)`,
    [id, answer.organisationId ?? null],
  );
  if (!row) throw new OrgRuleError("NOT_FOUND", t("That request has already been answered."));
  const request = toAccessRequest(row);
  if (answer.approve && request.organisationId && request.toolId) {
    await grantTool(deps, request.organisationId, request.toolId, request.userId);
  }
  const done = await sql.query(
    `UPDATE access_request SET status = $2, reply = $3, decided_by = $4, decided_at = now()
     WHERE id = $1 AND status = 'waiting' RETURNING id`,
    [id, answer.approve ? "approved" : "denied", answer.reply, actor.email],
  );
  if (!done.length)
    throw new OrgRuleError("NOT_FOUND", t("That request has already been answered."));
  await access.audit({
    actorId: actor.id,
    actorEmail: actor.email,
    action: answer.approve ? "app.access.approved" : "app.access.denied",
    target: request.email,
    detail: {
      organisationId: request.organisationId,
      app: request.appName,
      ...(answer.reply ? { reply: answer.reply } : {}),
    },
    ip,
  });
  if (emailEnabled(env)) {
    await sendAndLogMail(
      env,
      wordedMail("access_answer", {
        to: request.email,
        url: env.ACCOUNTS_URL,
        organisationId: request.organisationId,
        vars: {
          app: request.appName,
          answer: answer.approve ? "You can now open" : "You were not given access to",
          reply: answer.reply ? ` They said: ${answer.reply}` : "",
          who: actor.name || request.organisationName || "LifeSmart",
        },
      }),
      deps.fetch,
      access,
      { userId: request.userId, via: "access_answer" },
    );
  }
  return request;
}

async function grantTool({ sql, access }: Deps, orgId: string, toolId: string, userId: string) {
  const org = await access.orgs.get(orgId);
  const tool = org?.entitlements.find((e) => e.toolId === toolId);
  if (!org || !tool || !isEntitlementActive({ ...tool, endsAt: lastDay(tool) })) {
    throw new OrgRuleError(
      "TOOL_OFF",
      t`${toolLabel(toolId)} is not on for this organisation, so there is nothing to give yet.`,
    );
  }
  if (!org.members.some((m) => m.userId === userId)) {
    throw new OrgRuleError("NOT_A_MEMBER", t("They have left the organisation."));
  }
  if (!tool.restricted) return;
  await assertSeats(sql, org, [{ toolId, users: [userId] }]);
  await sql.query(
    `INSERT INTO organisation_tool_access (id, organisation_id, tool_id, user_id)
     VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
    [crypto.randomUUID(), orgId, toolId, userId],
  );
}

// ---- An organisation asking LifeSmart

export const REQUEST_KINDS = ["seats", "tool", "renewal"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export interface OrgRequest {
  id: string;
  organisationId: string;
  organisationName: string;
  kind: RequestKind;
  toolId: string;
  toolName: string;
  seats: number | null;
  note: string | null;
  status: "waiting" | "done" | "declined";
  reply: string | null;
  createdBy: string;
  createdAt: string;
  decidedAt: string | null;
}

const toOrgRequest = (r: Record<string, unknown>): OrgRequest => ({
  id: String(r.id),
  organisationId: String(r.organisation_id),
  organisationName: String(r.organisation_name),
  kind: r.kind as RequestKind,
  toolId: String(r.tool_id),
  toolName: toolLabel(String(r.tool_id)),
  seats: r.seats == null ? null : Number(r.seats),
  note: (r.note as string | null) ?? null,
  status: r.status as OrgRequest["status"],
  reply: (r.reply as string | null) ?? null,
  createdBy: String(r.created_by),
  createdAt: iso(r.created_at)!,
  decidedAt: iso(r.decided_at),
});

export async function listOrgRequests(sql: Sql, organisationIds: string[] | null) {
  const rows = await sql.query(
    `SELECT r.*, o.name AS organisation_name FROM organisation_request r
     JOIN organisation o ON o.id = r.organisation_id
     WHERE $1::text[] IS NULL OR r.organisation_id = ANY($1)
     ORDER BY r.status = 'waiting' DESC, r.created_at DESC LIMIT 200`,
    [organisationIds],
  );
  return rows.map(toOrgRequest);
}

/** What is being asked for, in words that finish "Oakfield asked for ...". */
export const requestText = (r: Pick<OrgRequest, "kind" | "seats" | "toolName">) =>
  ({
    seats: `${r.seats ?? "more"} seats for ${r.toolName}`,
    tool: r.toolName,
    renewal: `${r.toolName} to be renewed`,
  })[r.kind];

/** The same as a heading of its own, for the people who asked. */
export const askTitle = (r: Pick<OrgRequest, "kind" | "seats" | "toolName">): string => {
  if (r.kind === "seats") {
    return r.seats == null
      ? t`More seats for ${r.toolName}`
      : t`${r.seats} seats for ${r.toolName}`;
  }
  return r.kind === "renewal" ? t`${r.toolName} to be renewed` : r.toolName;
};

export async function askLifeSmart(
  deps: Deps,
  actor: Actor,
  org: { id: string; name: string },
  ask: { kind: RequestKind; toolId: string; seats: number | null; note: string | null },
  ip: string | null,
) {
  const { sql, access, env } = deps;
  const saved = await sql.query(
    `INSERT INTO organisation_request (id, organisation_id, kind, tool_id, seats, note, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id`,
    [crypto.randomUUID(), org.id, ask.kind, ask.toolId, ask.seats, ask.note, actor.email],
  );
  if (!saved.length) {
    throw new OrgRuleError(
      "ALREADY_ASKED",
      t("You have already asked. LifeSmart will reply by email."),
    );
  }
  const what = requestText({ ...ask, toolName: toolLabel(ask.toolId) });
  await access.audit({
    actorId: actor.id,
    actorEmail: actor.email,
    action: "org.request.sent",
    target: what,
    detail: { organisationId: org.id, ...ask },
    ip,
  });
  if (!emailEnabled(env)) return;
  for (const to of await lifesmartContacts(sql, access, org.id)) {
    await sendAndLogMail(
      env,
      wordedMail("org_request", {
        to,
        url: new URL("/admin/requests", env.ACCOUNTS_URL).toString(),
        vars: {
          organisation: org.name,
          what,
          who: actor.name || actor.email,
          note: ask.note ? ` They said: ${ask.note}` : "",
        },
      }),
      deps.fetch,
      access,
      { organisationId: org.id, via: "org_request" },
    );
  }
}

/** Staff answer. Yes to seats or a tool turns it on; a renewal needs its new end date. */
export async function answerOrgRequest(
  deps: Deps,
  actor: Actor,
  id: string,
  answer: { approve: boolean; reply: string | null; endsAt: string | null },
  ip: string | null,
) {
  const { sql, access, env } = deps;
  const [row] = await sql.query(
    `SELECT r.*, o.name AS organisation_name FROM organisation_request r
     JOIN organisation o ON o.id = r.organisation_id WHERE r.id = $1 AND r.status = 'waiting'`,
    [id],
  );
  if (!row) throw new OrgRuleError("NOT_FOUND", t("That request has already been answered."));
  const request = toOrgRequest(row);
  if (answer.approve) {
    const org = await access.orgs.get(request.organisationId);
    const now = org?.entitlements.find((e) => e.toolId === request.toolId);
    if (now?.billed && request.kind !== "seats") {
      throw new OrgRuleError("BILLED", t("A subscription pays for this. Change it under Billing."));
    }
    if (request.kind === "renewal" && !answer.endsAt) {
      throw new OrgRuleError("INVALID_DATE", t("Choose when the renewed access ends."));
    }
    // Seats that are paid for change what the organisation pays.
    if (now?.billed) {
      await changeToolSeats(deps, request.organisationId, request.toolId, request.seats);
    } else
      await access.orgs.upsertEntitlement(request.organisationId, {
        toolId: request.toolId,
        status: request.kind === "seats" ? (now?.status ?? "active") : "active",
        seats: request.seats ?? now?.seats ?? null,
        startsAt: now?.startsAt ?? null,
        endsAt: answer.endsAt ?? (request.kind === "tool" ? null : (now?.endsAt ?? null)),
        graceDays: now?.graceDays ?? 0,
      });
  }
  await sql.query(
    `UPDATE organisation_request SET status = $2, reply = $3, decided_by = $4, decided_at = now()
     WHERE id = $1`,
    [id, answer.approve ? "done" : "declined", answer.reply, actor.email],
  );
  const what = requestText(request);
  await access.audit({
    actorId: actor.id,
    actorEmail: actor.email,
    action: answer.approve ? "org.request.approved" : "org.request.declined",
    target: what,
    detail: { organisationId: request.organisationId, toolId: request.toolId },
    ip,
  });
  if (emailEnabled(env)) {
    await sendAndLogMail(
      env,
      wordedMail("org_request_answer", {
        to: request.createdBy,
        url: new URL("/org", env.ACCOUNTS_URL).toString(),
        organisationId: request.organisationId,
        vars: {
          organisation: request.organisationName,
          what,
          answer: answer.approve ? "Yes" : "Not this time",
          reply: answer.reply ? ` ${answer.reply}` : "",
        },
      }),
      deps.fetch,
      access,
      { organisationId: request.organisationId, via: "org_request_answer" },
    );
  }
}
