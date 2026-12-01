// Command-line equivalents of the accounts admin area (/admin). Run from apps/accounts.
//
//   npm run sso:invite -- --env staging --email teacher@school.org --name "Ms Teacher" --title "Teacher" --type intern --database-url-file <f> [--resend-key-file <f>]
//   npm run sso:emails -- --env staging --database-url-file <f>
//   npm run sso:set-staff -- --env production --email a@b.co --title "CEO" --type full-time --yes --database-url-file <f>
//   npm run sso:invites -- --env staging --database-url-file <f>
//   npm run sso:revoke-invite -- --env staging --email teacher@school.org --database-url-file <f>
//   npm run sso:domains -- --env staging [--add school.org.uk [--note "Pilot"] | --remove school.org.uk] --database-url-file <f>
//   npm run sso:users -- --env staging [--q smith] --database-url-file <f>
//   npm run sso:disable-user -- --env production --email x@y.com --yes --database-url-file <f>
//   npm run sso:enable-user -- --env production --email x@y.com --yes --database-url-file <f>
//   npm run sso:make-admin -- --env production --email you@lifesmartfinance.com [--revoke] --yes --database-url-file <f>
//
// Production changes need --yes. Every change is written to the audit log (actor "cli:<user>").
// sso:invite sends the branded email when RESEND_API_KEY (or --resend-key-file) is given;
// otherwise it writes the invite link to --out (mode 600, never printed). Inviting the same
// email again replaces the old link (that is "resend").
// Needs Node 22.18+ (runs the Worker's TypeScript helpers directly).
import { neon } from "@neondatabase/serverless";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import {
  INVITE_TTL_SECONDS,
  hashInviteToken,
  inviteMail,
  inviteStatus,
  inviteUrl,
  isEmail,
  newInviteToken,
  normalizeDomain,
  normalizeEmail,
} from "../src/access.ts";
import { sendAndLogMail } from "../src/email.ts";
import { parseEmployeeType, parseJobTitle } from "../src/staff.ts";
import { neonAccessStore } from "../src/access.ts";

export const ACCOUNTS_URLS = {
  staging: "https://staging-accounts.lifesmartfinance.com",
  production: "https://accounts.lifesmartfinance.com",
};

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, "");
    if (["yes", "revoke"].includes(key)) {
      out[key] = true;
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

function setup(args, { change }) {
  const accountsUrl = ACCOUNTS_URLS[args.env];
  if (!accountsUrl) throw new Error("--env must be staging or production");
  if (change && args.env === "production" && !args.yes)
    throw new Error("this changes PRODUCTION accounts; re-run with --yes");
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
  return { sql, accountsUrl, audit, access };
}

function emailArg(args) {
  const email = normalizeEmail(String(args.email ?? ""));
  if (!isEmail(email)) throw new Error("--email must be an email address");
  return email;
}

function staffArgs(args) {
  const jobTitle = parseJobTitle(args.title ?? args["job-title"] ?? null);
  const employeeType = parseEmployeeType(args.type ?? args["employee-type"] ?? null);
  if (jobTitle === undefined) throw new Error("--title must be a job title");
  if (employeeType === undefined) {
    throw new Error("--type must be intern, full-time, part-time, fractional or contractor");
  }
  return { jobTitle, employeeType };
}

async function userByEmail(sql, email) {
  const rows = await sql.query(`SELECT id, email, role, banned FROM "user" WHERE email = $1`, [
    email,
  ]);
  if (!rows[0]) throw new Error(`no account for ${email}`);
  return rows[0];
}

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");

export const commands = {
  async invite(args) {
    const { sql, accountsUrl, audit, access } = setup(args, { change: true });
    const email = emailArg(args);
    const name = args.name?.trim() || null;
    const staff = staffArgs(args);
    if ((await sql.query(`SELECT 1 FROM "user" WHERE email = $1`, [email])).length)
      throw new Error(`${email} already has a LifeSmart account`);
    const resendKey = args["resend-key-file"]
      ? readFileSync(args["resend-key-file"], "utf8").trim()
      : process.env.RESEND_API_KEY?.trim();
    const token = newInviteToken();
    await sql.query(
      `UPDATE invite SET revoked_at = now() WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL`,
      [email],
    );
    const id = randomUUID();
    await sql.query(
      `INSERT INTO invite (id, email, name, token_hash, expires_at, job_title, employee_type) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        id,
        email,
        name,
        await hashInviteToken(token),
        new Date(Date.now() + INVITE_TTL_SECONDS * 1000).toISOString(),
        staff.jobTitle,
        staff.employeeType,
      ],
    );
    await audit("invite.created", email, {
      inviteId: id,
      via: "cli",
      jobTitle: staff.jobTitle,
      employeeType: staff.employeeType,
    });
    const env = {
      ACCOUNTS_URL: accountsUrl,
      RESEND_API_KEY: resendKey,
      EMAIL_FROM: args.from ?? "LifeSmart <accounts@lifesmartfinance.com>",
    };
    const url = inviteUrl(env, token);
    if (resendKey) {
      await sendAndLogMail(
        env,
        inviteMail(env, { to: email, name, inviter: args.inviter || "LifeSmart", url }),
        fetch,
        access,
        { inviteId: id, via: "cli" },
      );
      await sql.query(`UPDATE invite SET sent_at = now() WHERE id = $1`, [id]);
      console.log(`Invite emailed to ${email} (expires in ${INVITE_TTL_SECONDS / 86400} days).`);
    } else {
      const out = args.out ?? `invite-${email.replace(/[^a-z0-9]+/g, "-")}.txt`;
      writeFileSync(out, url + "\n", { mode: 0o600 });
      console.log(
        `Invite created for ${email}. No RESEND_API_KEY, so the link is in ${out}: send it yourself, then delete the file.`,
      );
    }
  },
  async invites(args) {
    const { sql } = setup(args, { change: false });
    const rows = await sql.query(`SELECT * FROM invite ORDER BY created_at DESC LIMIT 200`);
    if (!rows.length) return console.log("(no invites)");
    for (const r of rows) {
      const status = inviteStatus({
        acceptedAt: r.accepted_at,
        revokedAt: r.revoked_at,
        expiresAt: new Date(r.expires_at),
      });
      console.log(
        `${status.padEnd(8)} ${r.email}${r.name ? ` (${r.name})` : ""}${r.job_title || r.employee_type ? `  ${r.job_title ?? ""} ${r.employee_type ?? ""}`.trimEnd() : ""}  sent ${day(r.sent_at)}  expires ${day(r.expires_at)}`,
      );
    }
  },
  async "revoke-invite"(args) {
    const { sql, audit } = setup(args, { change: true });
    const email = emailArg(args);
    const rows = await sql.query(
      `UPDATE invite SET revoked_at = now() WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id`,
      [email],
    );
    if (rows.length) await audit("invite.revoked", email, { via: "cli" });
    console.log(
      rows.length
        ? `Revoked ${rows.length} invite(s) for ${email}.`
        : `No pending invite for ${email}.`,
    );
  },
  async domains(args) {
    const change = Boolean(args.add || args.remove);
    const { sql, audit } = setup(args, { change });
    if (args.add) {
      const domain = normalizeDomain(args.add);
      if (!domain) throw new Error("--add needs a domain like school.org.uk");
      await sql.query(
        `INSERT INTO allowed_domain (domain, note) VALUES ($1, $2) ON CONFLICT (domain) DO UPDATE SET note = EXCLUDED.note`,
        [domain, args.note ?? null],
      );
      await audit("domain.added", domain, { via: "cli" });
      console.log(`Anyone @${domain} can now create an account.`);
    } else if (args.remove) {
      const domain = normalizeDomain(args.remove) ?? "";
      const rows = await sql.query(
        `DELETE FROM allowed_domain WHERE domain = $1 RETURNING domain`,
        [domain],
      );
      if (rows.length) await audit("domain.removed", domain, { via: "cli" });
      console.log(rows.length ? `Removed ${domain}.` : `${domain} was not allowed.`);
    }
    const rows = await sql.query(`SELECT domain, note FROM allowed_domain ORDER BY domain`);
    console.log(
      rows.length
        ? rows.map((r) => `@${r.domain}${r.note ? `  ${r.note}` : ""}`).join("\n")
        : "(no allowed domains: invite only)",
    );
  },
  async users(args) {
    const { sql } = setup(args, { change: false });
    const q = `%${(args.q ?? "").toLowerCase()}%`;
    const rows = await sql.query(
      `SELECT email, name, role, job_title, employee_type, banned, email_verified, created_at FROM "user" WHERE email LIKE $1 ORDER BY created_at DESC LIMIT 100`,
      [q],
    );
    for (const r of rows)
      console.log(
        `${r.email}  ${r.name}  ${r.role ?? "user"}  ${r.job_title ?? "-"}  ${r.employee_type ?? "-"}${r.banned ? "  DISABLED" : ""}${r.email_verified ? "" : "  (unconfirmed)"}  joined ${day(r.created_at)}`,
      );
    if (!rows.length) console.log("(no users)");
  },
  async "disable-user"(args) {
    const { sql, audit } = setup(args, { change: true });
    const user = await userByEmail(sql, emailArg(args));
    await sql.query(
      `UPDATE "user" SET banned = true, ban_reason = 'Disabled by LifeSmart staff' WHERE id = $1`,
      [user.id],
    );
    await sql.query(`DELETE FROM session WHERE user_id = $1`, [user.id]);
    await audit("user.disabled", user.email, { userId: user.id, via: "cli" });
    console.log(`Disabled ${user.email} and signed them out everywhere.`);
  },
  async "enable-user"(args) {
    const { sql, audit } = setup(args, { change: true });
    const user = await userByEmail(sql, emailArg(args));
    await sql.query(
      `UPDATE "user" SET banned = false, ban_reason = NULL, ban_expires = NULL WHERE id = $1`,
      [user.id],
    );
    await audit("user.enabled", user.email, { userId: user.id, via: "cli" });
    console.log(`Enabled ${user.email}.`);
  },
  async emails(args) {
    const { sql } = setup(args, { change: false });
    const rows = await sql.query(`SELECT * FROM email_log ORDER BY sent_at DESC LIMIT 200`);
    if (!rows.length) return console.log("(no emails)");
    for (const r of rows) {
      console.log(
        `${day(r.sent_at)}  ${(r.status ?? "").padEnd(16)}  ${r.template}  ${r.to_email}  ${r.subject}${r.resend_id ? `  ${r.resend_id}` : ""}`,
      );
    }
  },
  async "set-staff"(args) {
    const { sql, audit } = setup(args, { change: true });
    const email = emailArg(args);
    const staff = staffArgs(args);
    if (!staff.jobTitle && !staff.employeeType) throw new Error("pass --title and/or --type");
    const users = await sql.query(`SELECT id, email, job_title, employee_type FROM "user" WHERE email = $1`, [email]);
    if (users[0]) {
      const u = users[0];
      await sql.query(`UPDATE "user" SET job_title = COALESCE($2, job_title), employee_type = COALESCE($3, employee_type) WHERE id = $1`, [
        u.id,
        staff.jobTitle,
        staff.employeeType,
      ]);
      await audit("staff.updated", email, {
        userId: u.id,
        via: "cli",
        from: { jobTitle: u.job_title, employeeType: u.employee_type },
        to: staff,
      });
      console.log(`Updated staff profile for ${email}: ${staff.jobTitle ?? u.job_title ?? "-"} (${staff.employeeType ?? u.employee_type ?? "-"}).`);
      return;
    }
    const invites = await sql.query(
      `SELECT id FROM invite WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [email],
    );
    if (invites[0]) {
      await sql.query(`UPDATE invite SET job_title = COALESCE($2, job_title), employee_type = COALESCE($3, employee_type) WHERE id = $1`, [
        invites[0].id,
        staff.jobTitle,
        staff.employeeType,
      ]);
      await audit("invite.staff-set", email, { inviteId: invites[0].id, via: "cli", ...staff });
      console.log(`No account yet for ${email}. Set ${staff.jobTitle ?? "-"} (${staff.employeeType ?? "-"}) on their pending invite; it will apply when they accept.`);
      return;
    }
    throw new Error(`no account or pending invite for ${email}`);
  },
  async "make-admin"(args) {
    const { sql, audit } = setup(args, { change: true });
    const user = await userByEmail(sql, emailArg(args));
    const role = args.revoke ? "user" : "admin";
    await sql.query(`UPDATE "user" SET role = $2 WHERE id = $1`, [user.id, role]);
    await audit(args.revoke ? "admin.revoked" : "admin.granted", user.email, {
      userId: user.id,
      via: "cli",
    });
    console.log(`${user.email} is now ${role === "admin" ? "an admin" : "a normal user"}.`);
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  const run = commands[command];
  if (!run) {
    console.error(
      `usage: sso-admin.mjs ${Object.keys(commands).join("|")} --env staging|production ...`,
    );
    process.exit(1);
  }
  run(parseArgs(rest)).catch((err) => {
    console.error(String(err.message).replace(/postgres(ql)?:\/\/\S+/g, "<database url>"));
    process.exit(1);
  });
}
