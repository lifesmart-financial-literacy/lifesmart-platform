import { importPKCS8, SignJWT } from "jose";
import { symmetricDecrypt } from "better-auth/crypto";
import { isEmail, normalizeEmail } from "../access";
import { once } from "../admin/reminders";
import type { Sql } from "../db";
import { emailEnabled, sendAndLogMail } from "../email";
import { wordedMail } from "../email-wording";
import type { Env } from "../env";
import type { JobContext } from "../jobs";
import { errorFields, log } from "../observability";
import {
  type Changes,
  countChanges,
  describePlan,
  type DirectorySource,
  type Listed,
  plan,
  reconcile,
  recordRun,
  SOURCES,
  storeList,
} from "./directory";
import { orgContacts } from "./people";

/**
 * Lists of people we fetch ourselves, once a day: Google Workspace groups, Microsoft 365 groups,
 * and a school's staff from its information system through Wonde. To add another source, write a
 * function that returns a `Roster` and add it to `FETCHERS`, `CHECKS` and the form.
 */
export interface Roster {
  people: Listed[];
  groups: string[];
}
type PullSource = Exclude<DirectorySource, "scim">;
interface Credentials {
  config: Record<string, string>;
  secret: string;
  fetch: typeof fetch;
}

/** Something an admin can fix, in words meant for them. */
export class RosterError extends Error {}

const MAX_PAGES = 40;
const TIMEOUT_MS = 15_000;

async function ask<T>(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  who: string,
): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    log("warn", "roster.unreachable", { who, ...errorFields(error) });
    throw new RosterError(`${who} did not answer. We will try again tomorrow.`);
  }
  if (res.ok) return (await res.json()) as T;
  log("warn", "roster.refused", { who, status: res.status });
  if (res.status === 401 || res.status === 400) {
    throw new RosterError(`${who} did not accept the sign-in details. Check them and save again.`);
  }
  if (res.status === 403)
    throw new RosterError(`${who} says we are not allowed to read this. Check the permissions.`);
  if (res.status === 404)
    throw new RosterError(`${who} could not find one of the groups or schools you named.`);
  throw new RosterError(`${who} had a problem (${res.status}). We will try again tomorrow.`);
}

/** Follows pages until there are none, or there are far too many to be right. */
async function pages<T>(
  first: string,
  get: (url: string) => Promise<{ rows: T[]; next?: string | null }>,
) {
  const all: T[] = [];
  let url: string | null | undefined = first;
  for (let page = 0; url; page += 1) {
    // Stopping early would look like people had left.
    if (page >= MAX_PAGES)
      throw new RosterError("That list is too long for us to read. Choose smaller groups.");
    const { rows, next } = await get(url);
    all.push(...rows);
    url = next;
  }
  return all;
}

/** Puts the same person's groups together. */
function merge(groups: { name: string; people: Omit<Listed, "groups">[] }[]): Roster {
  const people = new Map<string, Listed>();
  for (const group of groups) {
    for (const person of group.people) {
      const email = normalizeEmail(person.email);
      if (!isEmail(email)) continue;
      const known = people.get(email) ?? { ...person, email, groups: [] };
      if (!known.groups.includes(group.name)) known.groups.push(group.name);
      people.set(email, known);
    }
  }
  return { people: [...people.values()], groups: groups.map((g) => g.name) };
}

export const namesIn = (text: string | undefined) => [
  ...new Set(
    (text ?? "")
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];

async function google({ config, secret, fetch }: Credentials): Promise<Roster> {
  const who = "Google Workspace";
  const account = JSON.parse(secret) as { client_email: string; private_key: string };
  const audience = "https://oauth2.googleapis.com/token";
  const key = await importPKCS8(account.private_key, "RS256").catch(() => {
    throw new RosterError("The private key in that file could not be read. Download a new one.");
  });
  const assertion = await new SignJWT({
    scope: [
      "https://www.googleapis.com/auth/admin.directory.group.readonly",
      "https://www.googleapis.com/auth/admin.directory.user.readonly",
    ].join(" "),
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.client_email)
    .setSubject(config.admin ?? "")
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(key);
  const { access_token } = await ask<{ access_token: string }>(
    fetch,
    audience,
    {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    },
    who,
  );
  const base = "https://admin.googleapis.com/admin/directory/v1";
  const get = <T>(url: string) =>
    ask<T>(fetch, url, { headers: { authorization: `Bearer ${access_token}` } }, who);
  const list = <T>(url: string, key: string) =>
    pages<T>(url, async (at) => {
      const body = await get<Record<string, unknown>>(at);
      const next = new URL(url);
      if (body.nextPageToken) next.searchParams.set("pageToken", String(body.nextPageToken));
      return { rows: (body[key] ?? []) as T[], next: body.nextPageToken ? next.toString() : null };
    });
  type User = {
    id: string;
    primaryEmail: string;
    suspended?: boolean;
    name?: { fullName?: string };
  };
  type Member = { id: string; email?: string; type: string };
  const groups = namesIn(config.groups);
  const [users, ...members] = await Promise.all([
    list<User>(`${base}/users?customer=my_customer&maxResults=500&projection=basic`, "users"),
    ...groups.map((name) =>
      list<Member>(
        `${base}/groups/${encodeURIComponent(name)}/members?maxResults=200&includeDerivedMembership=true`,
        "members",
      ),
    ),
  ]);
  const byId = new Map(users.map((u) => [u.id, u]));
  return merge(
    groups.map((name, at) => ({
      name,
      people: members[at]!.flatMap((m) => {
        const user = byId.get(m.id);
        // People outside the workspace and groups within groups are not staff accounts.
        if (m.type !== "USER" || !user) return [];
        return [
          {
            externalId: user.id,
            email: user.primaryEmail,
            name: user.name?.fullName ?? null,
            active: !user.suspended,
          },
        ];
      }),
    })),
  );
}

async function microsoft({ config, secret, fetch }: Credentials): Promise<Roster> {
  const who = "Microsoft 365";
  const { access_token } = await ask<{ access_token: string }>(
    fetch,
    `https://login.microsoftonline.com/${encodeURIComponent(config.tenant ?? "")}/oauth2/v2.0/token`,
    {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: config.clientId ?? "",
        client_secret: secret,
        scope: "https://graph.microsoft.com/.default",
      }),
    },
    who,
  );
  const base = "https://graph.microsoft.com/v1.0";
  const get = <T>(url: string) => {
    // The next page's address comes from the answer, and our token goes with it.
    if (!url.startsWith(`${base}/`)) throw new RosterError(`${who} sent us somewhere unexpected.`);
    return ask<T>(fetch, url, { headers: { authorization: `Bearer ${access_token}` } }, who);
  };
  type User = {
    id: string;
    displayName: string | null;
    mail: string | null;
    userPrincipalName: string;
    accountEnabled?: boolean;
  };
  return merge(
    await Promise.all(
      namesIn(config.groups).map(async (id) => {
        const at = `${base}/groups/${encodeURIComponent(id)}`;
        const [group, users] = await Promise.all([
          get<{ displayName: string }>(`${at}?$select=displayName`),
          pages<User>(
            `${at}/transitiveMembers/microsoft.graph.user?$select=id,displayName,mail,userPrincipalName,accountEnabled&$top=999`,
            async (url) => {
              const body = await get<{ value: User[]; "@odata.nextLink"?: string }>(url);
              return { rows: body.value, next: body["@odata.nextLink"] };
            },
          ),
        ]);
        return {
          name: group.displayName,
          people: users.map((u) => ({
            externalId: u.id,
            email: u.mail ?? u.userPrincipalName,
            name: u.displayName,
            active: u.accountEnabled !== false,
          })),
        };
      }),
    ),
  );
}

/** Wonde reads most UK school systems (SIMS, Arbor, Bromcom and others) and answers the same way. */
async function wonde({ config, secret, fetch }: Credentials): Promise<Roster> {
  const who = "Wonde";
  const base = "https://api.wonde.com/v1.0";
  type Employee = {
    id: string;
    forename: string | null;
    surname: string | null;
    contact_details?: { data?: { emails?: Record<string, string | null> } };
  };
  const staff = await pages<Employee>(
    `${base}/schools/${encodeURIComponent(config.school ?? "")}/employees?include=contact_details&per_page=200`,
    async (url) => {
      if (!url.startsWith(`${base}/`))
        throw new RosterError(`${who} sent us somewhere unexpected.`);
      const body = await ask<{
        data: Employee[];
        meta?: { pagination?: { next?: string | null } };
      }>(fetch, url, { headers: { authorization: `Bearer ${secret}` } }, who);
      return { rows: body.data, next: body.meta?.pagination?.next };
    },
  );
  const people = staff.flatMap((s) => {
    const emails = s.contact_details?.data?.emails ?? {};
    // Never someone's home address: that would make them a second account.
    const email = emails.work ?? emails.primary ?? emails.email;
    if (!email) return [];
    const name = [s.forename, s.surname].filter(Boolean).join(" ") || null;
    return [{ externalId: s.id, email, name, active: true }];
  });
  return merge([{ name: "Staff", people }]);
}

const FETCHERS: Record<PullSource, (with_: Credentials) => Promise<Roster>> = {
  google,
  microsoft,
  wonde,
};

/** What each source needs from an admin. Returns the field that is wrong, or the clean values. */
export function readRosterForm(
  source: PullSource,
  b: Record<string, unknown>,
  /** Saving without retyping the secret keeps the old one. */
  hasSecret: boolean,
): { config: Record<string, string>; secret: string | null } | { field: string; message: string } {
  const text = (name: string) => (typeof b[name] === "string" ? (b[name] as string).trim() : "");
  const secret = text("secret").slice(0, 10_000);
  if (!secret && !hasSecret)
    return { field: "secret", message: "This is needed to read the list." };
  if (source === "wonde") {
    const school = text("school");
    if (!/^[A-Za-z0-9]{4,40}$/.test(school)) {
      return { field: "school", message: "Enter the school's Wonde ID, such as A1930499544." };
    }
    return { config: { school }, secret: secret || null };
  }
  const groups = namesIn(text("groups"));
  if (!groups.length) return { field: "groups", message: "Name at least one group." };
  if (groups.length > 20) return { field: "groups", message: "Use 20 groups or fewer." };
  if (source === "google") {
    const admin = normalizeEmail(text("admin"));
    if (!isEmail(admin))
      return { field: "admin", message: "Enter an administrator's email address." };
    const wrong = groups.find((g) => !isEmail(normalizeEmail(g)));
    if (wrong) return { field: "groups", message: `"${wrong}" is not a group's email address.` };
    if (secret) {
      try {
        const file = JSON.parse(secret) as Record<string, unknown>;
        if (typeof file.client_email !== "string" || typeof file.private_key !== "string") throw 0;
      } catch {
        return {
          field: "secret",
          message: "Paste the whole key file. It starts with { and ends with }.",
        };
      }
    }
    return { config: { admin, groups: groups.join("\n") }, secret: secret || null };
  }
  const id = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const tenant = text("tenant");
  const clientId = text("clientId");
  if (!id.test(tenant))
    return { field: "tenant", message: "Copy the Directory (tenant) ID from Entra." };
  if (!id.test(clientId)) {
    return { field: "clientId", message: "Copy the Application (client) ID from Entra." };
  }
  const wrong = groups.find((g) => !id.test(g));
  if (wrong) return { field: "groups", message: `"${wrong}" is not a group's Object ID.` };
  return { config: { tenant, clientId, groups: groups.join("\n") }, secret: secret || null };
}

export async function fetchRoster(
  deps: { sql: Sql; env: Env; fetch: typeof fetch },
  orgId: string,
): Promise<Roster> {
  const [row] = await deps.sql.query(
    `SELECT source, config, secret FROM organisation_directory
     WHERE organisation_id = $1 AND source <> 'scim'`,
    [orgId],
  );
  if (!row) throw new RosterError("There is no list to read.");
  const roster = await FETCHERS[row.source as PullSource]({
    config: row.config as Record<string, string>,
    secret: await symmetricDecrypt({ key: deps.env.BETTER_AUTH_SECRET, data: String(row.secret) }),
    fetch: deps.fetch,
  });
  // An empty answer is far more likely to be a mistake over there than everyone leaving.
  if (!roster.people.some((p) => p.active)) {
    throw new RosterError(
      `${SOURCES[row.source as PullSource]} sent back nobody. Nothing was changed.`,
    );
  }
  return roster;
}

/** More than this many people going at once waits for an admin to look. */
const tooManyLeaving = (removing: number, managed: number) =>
  removing > Math.max(5, Math.floor(managed / 5));

type Deps = Pick<JobContext, "sql" | "env" | "access" | "fetch" | "auth">;

/** Reads the list and either applies it or leaves it for an admin to look at first. */
export async function syncRoster(
  deps: Deps,
  orgId: string,
  { preview = false } = {},
): Promise<{ status: "waiting" | "done" | "failed"; changes: Partial<Changes>; message?: string }> {
  const { sql } = deps;
  const failed = async (message: string) => {
    await sql.query(
      `UPDATE organisation_directory SET last_error = $2, last_error_at = now(), last_sync_at = now()
       WHERE organisation_id = $1`,
      [orgId, message],
    );
    await recordRun(sql, orgId, { status: "failed", message });
    return { status: "failed" as const, changes: {}, message };
  };
  let roster: Roster;
  try {
    roster = await fetchRoster(deps, orgId);
  } catch (error) {
    if (error instanceof RosterError) return failed(error.message);
    log("error", "roster.failed", errorFields(error));
    return failed("Something went wrong while reading the list. We will try again tomorrow.");
  }
  await sql.query(
    `UPDATE organisation_directory SET last_error = NULL, last_error_at = NULL, last_sync_at = now()
     WHERE organisation_id = $1`,
    [orgId],
  );
  const wanted = await plan(sql, orgId, roster.people, true);
  const changes = describePlan(wanted);
  // Only the newest list is worth asking about.
  await sql.query(
    `UPDATE directory_run SET status = 'dropped', snapshot = NULL
     WHERE organisation_id = $1 AND status = 'waiting'`,
    [orgId],
  );
  if (preview || tooManyLeaving(changes.remove.length, wanted.managed)) {
    await recordRun(sql, orgId, { status: "waiting", changes, snapshot: roster });
    return { status: "waiting", changes };
  }
  const done = await applyRoster(deps, orgId, roster);
  if (countChanges(done)) await recordRun(sql, orgId, { status: "done", changes: done });
  return { status: "done", changes: done };
}

async function applyRoster(deps: Deps, orgId: string, roster: Roster) {
  await storeList(deps.sql, orgId, roster.people, roster.groups);
  return reconcile(deps, orgId);
}

/** An admin has looked at a waiting list and said yes, or no. */
export async function answerRun(deps: Deps, orgId: string, runId: string, yes: boolean) {
  const { sql } = deps;
  const [run] = await sql.query(
    `UPDATE directory_run r SET status = $3, snapshot = NULL
     FROM (SELECT id, snapshot FROM directory_run WHERE id = $1 FOR UPDATE) was
     WHERE r.id = was.id AND r.organisation_id = $2 AND r.status = 'waiting'
     RETURNING was.snapshot`,
    [runId, orgId, yes ? "done" : "dropped"],
  );
  if (!run) return null;
  if (!yes) return { changes: null };
  await sql.query(`UPDATE organisation_directory SET automatic = true WHERE organisation_id = $1`, [
    orgId,
  ]);
  const changes = await applyRoster(deps, orgId, run.snapshot as Roster);
  await sql.query(`UPDATE directory_run SET changes = $2::jsonb WHERE id = $1`, [
    runId,
    JSON.stringify(changes),
  ]);
  return { changes };
}

/** Hourly: finishes anything half done, and reads each list that is a day old. */
export async function syncDirectories(ctx: JobContext): Promise<Record<string, unknown>> {
  const { sql, env, access } = ctx;
  const rows = await sql.query(
    `SELECT d.organisation_id, d.source, o.name, o.slug,
       d.source <> 'scim' AND d.automatic
         AND coalesce(d.last_sync_at, '-infinity') < now() - interval '23 hours' AS due
     FROM organisation_directory d JOIN organisation o ON o.id = d.organisation_id
     WHERE o.status = 'active' ORDER BY d.last_sync_at NULLS FIRST LIMIT 25`,
  );
  const out = { read: 0, changed: 0, waiting: 0, failed: 0 };
  for (const row of rows) {
    const orgId = String(row.organisation_id);
    if (!row.due) {
      const changes = await reconcile(ctx, orgId);
      if (countChanges(changes)) {
        out.changed += 1;
        await recordRun(sql, orgId, { status: "done", changes });
      }
      continue;
    }
    out.read += 1;
    const { status, changes, message } = await syncRoster(ctx, orgId);
    if (status === "done") {
      if (countChanges(changes)) out.changed += 1;
      continue;
    }
    out[status] += 1;
    // One email while it stays broken, not one a day.
    const day = new Date().toISOString().slice(0, 10);
    const key = `directory:${orgId}:${status === "waiting" ? day : (message ?? "").slice(0, 80)}`;
    if (!emailEnabled(env) || !(await once(sql, key))) continue;
    for (const to of await orgContacts(sql, orgId, ["owner", "admin"])) {
      await sendAndLogMail(
        env,
        wordedMail("directory_check", {
          to,
          url: new URL(`/org/${String(row.slug)}/directory`, env.ACCOUNTS_URL).toString(),
          organisationId: orgId,
          vars: {
            organisation: String(row.name),
            source: SOURCES[row.source as DirectorySource],
            what:
              status === "waiting"
                ? `The latest list would remove ${changes.remove?.length ?? 0} people, so we have not changed anything yet.`
                : (message ?? ""),
          },
        }),
        ctx.fetch,
        access,
        { via: "directory" },
      );
    }
  }
  return out;
}
