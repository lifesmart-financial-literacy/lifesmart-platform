// Set up a customer organisation without the browser. Run from apps/accounts.
//
//   npm run orgs:create -- --env staging --name "North School" --kind school --domain north.school --signup domain --tool live,home --seats 40 --email head@north.school --person-name "Head Teacher" --org-role owner --database-url-file <f>
//   npm run orgs:entitle -- --env staging --slug north-school --tool financial-quiz --status trial --ends 2026-12-31 --database-url-file <f>
//   npm run orgs:invite -- --env staging --slug north-school --email teacher@north.school --name "Ms Teacher" --role member --database-url-file <f>
//
// Production changes need --yes. Every change is written to the audit log (actor "cli:<user>").
// An invite emails when RESEND_API_KEY or --resend-key-file is set; otherwise the link is written
// to --out (mode 600). A person who already has a staff account is not added: open a support session.
import { neon } from "@neondatabase/serverless";
import { readFileSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { randomUUID } from "node:crypto";
import {
  hashInviteToken,
  inviteMail,
  inviteUrl,
  isEmail,
  newInviteToken,
  normalizeEmail,
  neonAccessStore,
  INVITE_TTL_SECONDS,
} from "../src/access.ts";
import { sendAndLogMail } from "../src/email.ts";
import { isOrgRuleError, isOrgRole } from "../src/orgs.ts";

const ACCOUNTS_URLS = {
  staging: "https://staging-accounts.lifesmartfinance.com",
  production: "https://accounts.lifesmartfinance.com",
};

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, "");
    if (key === "yes") {
      out.yes = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--"))
      throw new Error(`missing value for --${key}`);
    out[key] = value;
    i++;
  }
  return out;
}

function setup(args) {
  const accountsUrl = ACCOUNTS_URLS[args.env];
  if (!accountsUrl) throw new Error("--env must be staging or production");
  if (args.env === "production" && !args.yes) {
    throw new Error("this changes PRODUCTION accounts; re-run with --yes");
  }
  const url = args["database-url-file"]
    ? readFileSync(args["database-url-file"], "utf8").trim()
    : process.env.DATABASE_URL?.trim();
  if (!url)
    throw new Error("set DATABASE_URL or pass --database-url-file (the accounts DB for --env)");
  const sql = neon(url);
  const access = neonAccessStore({ DATABASE_URL: url, ACCOUNTS_URL: accountsUrl });
  const actor = `cli:${userInfo().username}`;
  const audit = (action, target, detail) =>
    sql.query(
      `INSERT INTO audit_log (id, actor_id, actor_email, action, target, detail) VALUES ($1, NULL, $2, $3, $4, $5)`,
      [randomUUID(), actor, action, target, detail ? JSON.stringify(detail) : null],
    );
  return { sql, accountsUrl, access, audit };
}

function splitList(value) {
  return String(value ?? "")
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

async function orgBySlug(sql, slug) {
  const rows = await sql.query(`SELECT id, slug, name, kind FROM organisation WHERE slug = $1`, [
    slug,
  ]);
  if (!rows[0]) throw new Error(`no organisation with slug ${slug}`);
  return rows[0];
}

async function userByEmail(sql, email) {
  const rows = await sql.query(`SELECT id, email, principal FROM "user" WHERE email = $1`, [email]);
  return rows[0] ?? null;
}

function mailEnv(args, accountsUrl) {
  const resendKey = args["resend-key-file"]
    ? readFileSync(args["resend-key-file"], "utf8").trim()
    : process.env.RESEND_API_KEY?.trim();
  return {
    resendKey,
    env: {
      ACCOUNTS_URL: accountsUrl,
      RESEND_API_KEY: resendKey,
      EMAIL_FROM: args.from ?? "LifeSmart <accounts@lifesmartfinance.com>",
    },
  };
}

async function invitePerson(ctx, org, email, name, role) {
  const existing = await userByEmail(ctx.sql, email);
  if (existing?.principal === "employee") {
    throw new Error(
      `${email} already has a LifeSmart staff account. Open a support session instead of inviting them into ${org.slug}.`,
    );
  }
  if (existing) {
    await ctx.access.orgs.addMember(org.id, existing.id, role, null);
    await ctx.audit("org.member.added", email, {
      organisationId: org.id,
      userId: existing.id,
      role,
      via: "cli",
    });
    console.log(`${email} is already an external account. Added to ${org.name} as ${role}.`);
    return;
  }
  const token = newInviteToken();
  const invite = await ctx.access.createInvite({
    email,
    name,
    invitedBy: null,
    tokenHash: await hashInviteToken(token),
    expiresAt: new Date(Date.now() + INVITE_TTL_SECONDS * 1000),
    organisationId: org.id,
    orgRole: role,
    principal: "external",
  });
  await ctx.audit("org.invite.created", email, {
    organisationId: org.id,
    inviteId: invite.id,
    role,
    via: "cli",
  });
  const { resendKey, env } = mailEnv(ctx.args, ctx.accountsUrl);
  const url = inviteUrl(env, token);
  if (resendKey) {
    await sendAndLogMail(
      env,
      inviteMail(env, { to: email, name, inviter: ctx.args.inviter || "LifeSmart", url }),
      fetch,
      ctx.access,
      { inviteId: invite.id, via: "cli", organisationId: org.id },
    );
    await ctx.sql.query(`UPDATE invite SET sent_at = now() WHERE id = $1`, [invite.id]);
    console.log(`Invite emailed to ${email} for ${org.name} (${role}).`);
  } else {
    const out = ctx.args.out ?? `invite-${email.replace(/[^a-z0-9]+/g, "-")}.txt`;
    writeFileSync(out, url + "\n", { mode: 0o600 });
    console.log(`Invite created for ${email}. No RESEND_API_KEY, so the link is in ${out}.`);
  }
}

async function create(args) {
  const ctx = { ...setup(args), args };
  const name = String(args.name ?? "").trim();
  const kind = String(args.kind ?? "").trim();
  if (!name) throw new Error("--name is required");
  if (!kind) throw new Error("--kind is required (school, trust, business, charity or partner)");
  let parentId = null;
  if (args.parent) parentId = (await orgBySlug(ctx.sql, args.parent)).id;
  const tools = splitList(args.tool ?? args.tools);
  const seats = args.seats == null || args.seats === "" ? null : Number(args.seats);
  const status = args.status ?? "active";
  const org = await ctx.access.orgs.create({
    name,
    kind,
    slug: args.slug ?? null,
    parentId,
    signupPolicy: args.signup ?? "invite",
    country: args.country ?? null,
    domains: splitList(args.domain ?? args.domains),
    entitlements: tools.map((toolId) => ({ toolId, status, seats })),
  });
  await ctx.audit("org.created", org.slug, {
    organisationId: org.id,
    kind: org.kind,
    via: "cli",
    tools: org.entitlements.map((entitlement) => entitlement.toolId),
  });
  console.log(`Created ${org.name} (${org.slug}, ${org.id}).`);
  if (args.email) {
    const email = normalizeEmail(String(args.email));
    if (!isEmail(email)) throw new Error("--email must be an email address");
    const role = String(args["org-role"] ?? args.role ?? "owner");
    if (!isOrgRole(role)) throw new Error("--org-role must be owner, admin or member");
    await invitePerson(ctx, org, email, String(args["person-name"] ?? "").trim() || null, role);
  }
}

async function entitle(args) {
  const ctx = setup(args);
  const slug = String(args.slug ?? "").trim();
  const toolId = String(args.tool ?? "").trim();
  if (!slug || !toolId) throw new Error("--slug and --tool are required");
  const org = await orgBySlug(ctx.sql, slug);
  const seats = args.seats == null || args.seats === "" ? null : Number(args.seats);
  await ctx.access.orgs.upsertEntitlement(org.id, {
    toolId,
    status: args.status ?? "active",
    seats,
    endsAt: args.ends ?? null,
  });
  await ctx.audit("org.entitlement.saved", toolId, {
    organisationId: org.id,
    status: args.status ?? "active",
    via: "cli",
  });
  console.log(`${org.name} now has ${toolId} (${args.status ?? "active"}).`);
}

async function invite(args) {
  const ctx = { ...setup(args), args };
  const slug = String(args.slug ?? "").trim();
  const email = normalizeEmail(String(args.email ?? ""));
  if (!slug) throw new Error("--slug is required");
  if (!isEmail(email)) throw new Error("--email must be an email address");
  const role = String(args.role ?? "member");
  if (!isOrgRole(role)) throw new Error("--role must be owner, admin or member");
  const org = await orgBySlug(ctx.sql, slug);
  await invitePerson(ctx, org, email, args.name?.trim() || null, role);
}

const commands = { create, entitle, invite };
const [command, ...rest] = process.argv.slice(2);
const run = commands[command];
if (!run) {
  console.error(
    "usage: node scripts/orgs.mjs <create|entitle|invite> --env staging|production ...",
  );
  process.exit(1);
}
run(parseArgs(rest)).catch((error) => {
  if (isOrgRuleError(error)) {
    console.error(`${error.code}: ${error.message}`);
  } else {
    console.error(error instanceof Error ? error.message : error);
  }
  process.exit(1);
});
