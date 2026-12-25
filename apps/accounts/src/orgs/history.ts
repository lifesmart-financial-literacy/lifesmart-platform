import type { Sql } from "../db";
import { m, t } from "../i18n";
import { actionLabel } from "../labels";
import { csvCell, decodeLogCursor, encodeLogCursor } from "../log-query";
import type { Portal } from "./portal";

export interface HistoryRow {
  id: string;
  action: string;
  who: string | null;
  /** Done by LifeSmart, not by the organisation's own people. */
  staff: boolean;
  about: string | null;
  organisation: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

/** What an organisation may see of the log. Staff notes, tags and internals are left out. */
export const HISTORY_GROUPS: Record<string, { label: string; actions: string }> = {
  people: {
    label: m("People and invitations"),
    actions: "^(org[.](member|invite|group)|invite[.])",
  },
  tools: { label: m("Tools"), actions: "^(org[.](entitlement|tool|request)|app[.]access)" },
  billing: { label: m("Billing"), actions: "^org[.](billing|entitlement[.]billed)" },
  settings: {
    label: m("Settings and security"),
    actions:
      "^org[.](security|sso|directory|domain|brand|email|contacts|agreement|trust_access|updated|suspended|activated|created)",
  },
  support: { label: m("LifeSmart support"), actions: "^org[.]support" },
};
const VISIBLE = `^(org[.]|invite[.]|app[.]access)`;

const day = (value: string | null, end = false) =>
  value && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T${end ? "23:59:59.999" : "00:00:00.000"}Z`
    : null;

/** The organisation's log, and for a trust the logs of the schools it can see. */
export async function orgHistory(
  sql: Sql,
  portal: Pick<Portal, "org">,
  query: URLSearchParams,
  limit = 50,
): Promise<{ rows: HistoryRow[]; next: string | null }> {
  const cursor = decodeLogCursor(query.get("cursor"));
  const q = (query.get("q") ?? "").trim().slice(0, 100);
  const rows = await sql.query(
    `SELECT a.id, a.action, a.actor_id, a.actor_email, a.target, a.detail, a.created_at,
       o.name AS organisation, u.principal = 'employee' AS staff, t.email AS target_email
     FROM audit_log a
     JOIN organisation o ON o.id = a.detail ->> 'organisationId'
     LEFT JOIN "user" u ON u.id = a.actor_id
     LEFT JOIN "user" t ON t.id = a.target
     WHERE (o.id = $1 OR (o.parent_id = $1 AND o.trust_access <> 'none'))
       AND ($2::text IS NULL OR o.id = $2) AND a.action ~ $3 AND a.action ~ $4
       AND ($5 = '' OR strpos(lower(concat_ws(' ', a.actor_email, a.target, t.email)), lower($5)) > 0)
       AND ($6::timestamptz IS NULL OR a.created_at >= $6)
       AND ($7::timestamptz IS NULL OR a.created_at <= $7)
       AND ($8::timestamptz IS NULL OR (date_trunc('milliseconds', a.created_at), a.id) < ($8, $9))
     ORDER BY date_trunc('milliseconds', a.created_at) DESC, a.id DESC LIMIT $10`,
    [
      portal.org.id,
      query.get("school") || null,
      VISIBLE,
      HISTORY_GROUPS[query.get("kind") ?? ""]?.actions ?? VISIBLE,
      q,
      day(query.get("from")),
      day(query.get("to"), true),
      cursor?.at ?? null,
      cursor?.id ?? null,
      limit + 1,
    ],
  );
  const page = rows.slice(0, limit).map((r) => ({
    id: String(r.id),
    action: String(r.action),
    who: (r.actor_email as string | null) ?? null,
    staff: Boolean(r.staff) || (!r.actor_id && Boolean(r.actor_email)),
    about: ((r.target_email ?? r.target) as string | null) ?? null,
    organisation: String(r.organisation),
    detail: (r.detail ?? {}) as Record<string, unknown>,
    createdAt: new Date(r.created_at as string).toISOString(),
  }));
  const last = page.at(-1);
  return {
    rows: page,
    next: rows.length > limit && last ? encodeLogCursor(new Date(last.createdAt), last.id) : null,
  };
}

export const historyCsv = (rows: HistoryRow[]) =>
  [
    [t("When"), t("Who"), t("LifeSmart staff"), t("What"), t("About"), t("Organisation")],
    ...rows.map((r) => [
      r.createdAt,
      r.who ?? t("Automatic"),
      r.staff ? t("Yes") : t("No"),
      actionLabel(r.action),
      r.about ?? "",
      r.organisation,
    ]),
  ]
    .map((line) => line.map(csvCell).join(","))
    .join("\r\n");
