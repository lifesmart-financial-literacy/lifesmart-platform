/** Numbers about use. Never about one person. */
import { z } from "zod";
import { FIELDS, via } from "../define";
import { f, McpFault, q, RANGE, type Endpoint } from "../types";

const category = "analytics" as const;
const DAY = z.iso.date().optional();
const MAX_DAYS = 366;
const COUNTED = {
  users_created: `SELECT created_at AS at FROM "user"`,
  sessions_created: `SELECT created_at AS at FROM "session"`,
  sign_ins: "SELECT at FROM sign_in_attempt WHERE ok",
  failed_sign_ins: "SELECT at FROM sign_in_attempt WHERE NOT ok",
  invites_sent: "SELECT created_at AS at FROM invite",
  invites_accepted: "SELECT accepted_at AS at FROM invite WHERE accepted_at IS NOT NULL",
} as const;
type Metric = keyof typeof COUNTED;
const n = f.num;

const series: Endpoint = {
  name: "analytics_timeseries_get",
  path: "/analytics/timeseries",
  category,
  method: "GET",
  kind: "read",
  idempotent: true,
  summary: "One number over time",
  description: `Counts one thing for each day or week, in London time. ${RANGE.default} days unless you choose others, ${MAX_DAYS} at most.`,
  when: "you want to see whether something is going up or down.",
  not: "a total for right now. See analytics_totals_get.",
  input: z.strictObject({
    metric: q.pick("What to count.", Object.keys(COUNTED) as [Metric, ...Metric[]]),
    interval: q.pick("A point for each day or week. day if left out.", ["day", "week"]).optional(),
    from: DAY.describe("The first day."),
    to: DAY.describe("The last day. Today if left out."),
    fields: FIELDS,
  }),
  output: z.object({
    metric: f.text("What was counted."),
    interval: f.text("day or week."),
    from: f.text("The first day."),
    to: f.text("The last day."),
    points: z
      .array(
        z.object({ date: f.text("The day, or the Monday of the week."), value: n("How many.") }),
      )
      .describe("Oldest first. Days with none are left out."),
  }),
  list: false,
  omits: "Days with nothing to count, and anything about who.",
  cost: {
    tables: ["user", "session", "sign_in_attempt", "invite"],
    columns: "One date from one of them",
    rows: "The ones between the two days, counted in the database",
  },
  effects: "None",
  audit: [],
  errors: [
    { status: 400, code: "range_too_wide", why: `At most ${MAX_DAYS} days, and from before to.` },
  ],
  covers: [],
  example: { metric: "sign_ins", interval: "week" },
  async run({ sql }, given) {
    const metric = given.metric as Metric;
    const interval = given.interval === "week" ? "week" : "day";
    const to = String(given.to ?? new Date().toISOString().slice(0, 10));
    const from = String(
      given.from ??
        new Date(Date.parse(to) - RANGE.default * 86_400_000).toISOString().slice(0, 10),
    );
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (days < 0 || days > MAX_DAYS) {
      throw new McpFault(400, "range_too_wide", `Choose at most ${MAX_DAYS} days, from before to.`);
    }
    const points = await sql.query(
      `SELECT to_char(date_trunc($1, at AT TIME ZONE 'Europe/London'), 'YYYY-MM-DD') AS date,
         count(*)::int AS value
       FROM (${COUNTED[metric]}) counted
       WHERE at >= $2::date::timestamp AT TIME ZONE 'Europe/London'
         AND at < ($3::date + 1)::timestamp AT TIME ZONE 'Europe/London'
       GROUP BY 1 ORDER BY 1`,
      [interval, from, to],
    );
    return { metric, interval, from, to, points };
  },
};

const TOTALS = {
  users: [`SELECT count(*) FROM "user"`, n("Accounts.")],
  usersDisabled: [`SELECT count(*) FROM "user" WHERE banned`, n("Accounts turned off.")],
  organisations: [
    "SELECT count(*) FROM organisation WHERE status = 'active'",
    n("Active organisations."),
  ],
  invitesWaiting: [
    "SELECT count(*) FROM invite WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()",
    n("Invitations nobody has answered."),
  ],
  apps: [
    "SELECT count(*) FROM oauth_client WHERE NOT coalesce(disabled, false)",
    n("Apps people can sign in to."),
  ],
  roles: ["SELECT count(*) FROM role", n("Roles.")],
} as const;

const totals: Endpoint = {
  ...series,
  name: "analytics_totals_get",
  path: "/analytics/totals",
  summary: "Totals right now",
  description: "How many accounts, organisations, waiting invitations, apps and roles there are.",
  when: "you need a number for a report.",
  not: "change over time. See analytics_timeseries_get.",
  input: z.strictObject({
    fields: FIELDS,
  }),
  output: z.object(Object.fromEntries(Object.entries(TOTALS).map(([k, [, type]]) => [k, type]))),
  omits: "Anything about who.",
  cost: {
    tables: ["user", "organisation", "invite", "oauth_client", "role"],
    columns: "None. They are only counted",
    rows: "All of each table you ask for",
  },
  errors: [],
  example: { fields: ["users", "organisations"] },
  async run({ sql }, _given, fields) {
    const asked = Object.entries(TOTALS).filter(([k]) => !fields || fields.includes(k));
    const [row] = await sql.query(
      `SELECT ${asked.map(([k, [count]]) => `(${count})::int AS "${k}"`).join(", ")}`,
    );
    return row!;
  },
};

export const analyticsEndpoints: Endpoint[] = [
  totals,
  series,
  via({
    name: "analytics_insights_get",
    path: "/analytics/insights",
    route: "GET /api/admin/insights",
    category,
    summary: "How sign-in is going",
    description:
      "Sign-ins by day and by way, why others failed, how many use two steps, invitations, and the busiest organisations and apps.",
    when: "you want the whole picture for a week, a month or three.",
    not: "one number. analytics_timeseries_get reads much less.",
    input: { days: q.pick("How far back. 30 if left out.", ["7", "30", "90"]).optional() },
    output: {
      days: n("How far back."),
      daily: f.rows("For each day: people, signIns and failed."),
      methods: f.rows("Ways people signed in, and how often."),
      reasons: f.rows("Why sign-ins failed, and how often."),
      adoption: f.data("People, and how many have an authenticator, a passkey or either."),
      invites: f.data("Sent, accepted, waiting, expired and revoked."),
      organisations: f.rows("The busiest organisations."),
      apps: f.rows("The busiest apps."),
    },
    tables: [
      "sign_in_attempt",
      "user",
      "passkey",
      "invite",
      "organisation",
      "organisation_member",
      "analytics_event",
    ],
    rows: "All sign-ins in that time, counted in the database",
    covers: [],
    example: { days: "7", fields: ["adoption"] },
  }),
];
