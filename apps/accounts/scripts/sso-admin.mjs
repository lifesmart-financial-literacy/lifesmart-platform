// Command-line equivalents of the accounts admin area (/admin). Run from apps/accounts.
//
//   npm run sso:invite -- --env staging --email teacher@school.org --name "Ms Teacher" --title "Teacher" --type intern --roles intern --database-url-file <f> [--resend-key-file <f>]
//   npm run sso:roles -- --env production --database-url-file <f>
//   npm run sso:set-roles -- --env production --email a@b.co --roles leadership,staff --yes --database-url-file <f>
//   npm run sso:set-override -- --env production --email a@b.co --permission wrapped.view_all --effect grant --reason "EA" --yes --database-url-file <f>
//   npm run sso:emails -- --env staging --database-url-file <f>
//   npm run sso:set-staff -- --env production --email a@b.co --title "CEO" --type full-time --yes --database-url-file <f>
//   npm run sso:invites -- --env staging --database-url-file <f>
//   npm run sso:revoke-invite -- --env staging --email teacher@school.org --database-url-file <f>
//   npm run sso:domains -- --env staging [--add school.org.uk [--note "Pilot"] | --remove school.org.uk] --database-url-file <f>
//   npm run sso:users -- --env staging [--q smith] --database-url-file <f>
//   npm run sso:disable-user -- --env production --email x@y.com --yes --database-url-file <f>
//   npm run sso:enable-user -- --env production --email x@y.com --yes --database-url-file <f>
//   npm run sso:make-admin -- --env production --email you@lifesmartfinance.com [--revoke] --yes --database-url-file <f>
//   npm run sso:mfa-reset -- --env production --email x@y.com --reason "Lost phone, ticket SUP-1" --yes --database-url-file <f> [--resend-key-file <f>]
//   npm run sso:mfa-status -- --env production --database-url-file <f>
//   npm run sso:rotate-signing-key -- --env production [--revoke] --yes --database-url-file <f>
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
import {
  parseRoleTokens,
  resolveRoleTokens,
  guardRoleAssignment,
  isProtectedAdminEmail,
} from "../src/rbac.ts";
import { isPermissionKey, isAlwaysOwnerEmail } from "../../../packages/permissions/src/index.ts";

export const ACCOUNTS_URLS = {
  staging: "https://staging-accounts.lifesmartfinance.com",
  production: "https://accounts.lifesmartfinance.com",
};

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, "");
    if (["yes", "revoke", "remove", "assign-defaults"].includes(key)) {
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

async function resolveRoles(access, args) {
  const tokens = parseRoleTokens(args.roles ?? args.role ?? "");
  if (!tokens.length) return [];
  await access.ensureSystemRoles();
  const roles = await access.listRoles();
  const { ids, unknown } = resolveRoleTokens(tokens, roles);
  if (unknown.length) throw new Error(`unknown role(s): ${unknown.join(", ")}`);
  return ids;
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
    const roleIds = await resolveRoles(access, args);
    if (roleIds.length) await access.setInviteRoleIds(id, roleIds);
    await audit("invite.created", email, {
      inviteId: id,
      via: "cli",
      jobTitle: staff.jobTitle,
      employeeType: staff.employeeType,
      roleIds,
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
    const reason =
      String(args.reason ?? args.r ?? "")
        .trim()
        .slice(0, 200) || "Disabled by LifeSmart staff";
    await sql.query(`UPDATE "user" SET banned = true, ban_reason = $2 WHERE id = $1`, [
      user.id,
      reason,
    ]);
    await sql.query(`DELETE FROM session WHERE user_id = $1`, [user.id]);
    // Revoke OIDC tokens (including offline_access refresh tokens that survive session delete).
    await sql
      .query(
        `UPDATE oauth_access_token SET revoked = now() WHERE user_id = $1 AND revoked IS NULL`,
        [user.id],
      )
      .catch(() => {});
    await sql
      .query(
        `UPDATE oauth_refresh_token SET revoked = now() WHERE user_id = $1 AND revoked IS NULL`,
        [user.id],
      )
      .catch(() => {});
    // Deactivate API keys this person created (created_by is their email).
    const keys = await sql
      .query(
        `UPDATE api_keys SET revoked_at = now()
         WHERE lower(created_by) = lower($1) AND revoked_at IS NULL
         RETURNING id`,
        [user.email],
      )
      .catch(() => []);
    // Staging Access: prefer the accounts Worker (admin UI / API). From the CLI, re-run
    // `node scripts/sync-access-group.mjs` after disable so banned users drop out of the
    // staff group; domain users still need the deny group / session revoke via the Worker.
    await audit("user.disabled", user.email, {
      userId: user.id,
      via: "cli",
      reason,
      apiKeysRevoked: keys.map((k) => k.id),
      cloudflareAccess: { skipped: true, reason: "cli_use_sync_or_admin_api" },
    });
    console.log(`Disabled ${user.email} and signed them out everywhere.`);
    console.log(
      "If staging Access is configured, re-run scripts/sync-access-group.mjs (or disable via /admin) to cut Cloudflare Access.",
    );
  },
  async "enable-user"(args) {
    const { sql, audit } = setup(args, { change: true });
    const user = await userByEmail(sql, emailArg(args));
    await sql.query(
      `UPDATE "user" SET banned = false, ban_reason = NULL, ban_expires = NULL WHERE id = $1`,
      [user.id],
    );
    await audit("user.enabled", user.email, {
      userId: user.id,
      via: "cli",
      cloudflareAccess: { skipped: true, reason: "cli_use_sync_or_admin_api" },
    });
    console.log(`Enabled ${user.email}.`);
    console.log(
      "If staging Access is configured, re-run scripts/sync-access-group.mjs (or enable via /admin) to restore Cloudflare Access.",
    );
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
    const users = await sql.query(
      `SELECT id, email, job_title, employee_type FROM "user" WHERE email = $1`,
      [email],
    );
    if (users[0]) {
      const u = users[0];
      await sql.query(
        `UPDATE "user" SET job_title = COALESCE($2, job_title), employee_type = COALESCE($3, employee_type) WHERE id = $1`,
        [u.id, staff.jobTitle, staff.employeeType],
      );
      await audit("staff.updated", email, {
        userId: u.id,
        via: "cli",
        from: { jobTitle: u.job_title, employeeType: u.employee_type },
        to: staff,
      });
      console.log(
        `Updated staff profile for ${email}: ${staff.jobTitle ?? u.job_title ?? "-"} (${staff.employeeType ?? u.employee_type ?? "-"}).`,
      );
      return;
    }
    const invites = await sql.query(
      `SELECT id FROM invite WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [email],
    );
    if (invites[0]) {
      await sql.query(
        `UPDATE invite SET job_title = COALESCE($2, job_title), employee_type = COALESCE($3, employee_type) WHERE id = $1`,
        [invites[0].id, staff.jobTitle, staff.employeeType],
      );
      await audit("invite.staff-set", email, { inviteId: invites[0].id, via: "cli", ...staff });
      console.log(
        `No account yet for ${email}. Set ${staff.jobTitle ?? "-"} (${staff.employeeType ?? "-"}) on their pending invite; it will apply when they accept.`,
      );
      return;
    }
    throw new Error(`no account or pending invite for ${email}`);
  },
  /** The key that signs tokens for apps. --revoke also stops tokens the old one signed. */
  async "rotate-signing-key"(args) {
    const { sql, audit } = setup(args, { change: true });
    const [{ n }] = args.revoke
      ? await sql.query(`WITH d AS (DELETE FROM jwks RETURNING 1) SELECT count(*)::int AS n FROM d`)
      : await sql.query(
          `WITH d AS (UPDATE jwks SET expires_at = now()
             WHERE expires_at IS NULL OR expires_at > now() RETURNING 1)
           SELECT count(*)::int AS n FROM d`,
        );
    await audit(args.revoke ? "signing_key.revoked" : "signing_key.replaced", "jwks", {
      via: "cli",
      keys: n,
    });
    console.log(`${n} key(s) ${args.revoke ? "removed" : "retired"}. The next sign-in makes one.`);
  },
  async "make-admin"(args) {
    const { sql, audit, access } = setup(args, { change: true });
    await access.ensureSystemRoles();
    const user = await userByEmail(sql, emailArg(args));
    const previous = await access.getUserRoleIds(user.id);
    const next = args.revoke
      ? previous.filter((id) => id !== "admin")
      : [...new Set([...previous, "admin"])];
    const blocked = guardRoleAssignment({
      email: user.email,
      nextRoleIds: next,
      previousRoleIds:
        user.role === "admin" || previous.includes("admin") || previous.includes("owner")
          ? [...new Set([...previous, "admin"])]
          : previous,
      adminCount: await access.countAdmins(),
      ownerCount: await access.countOwners(),
      actorIsAdmin: true,
      actorIsOwner: true,
      actorLevel: "owner",
    });
    if (blocked) throw new Error(blocked.error);
    await access.setUserRoleIds(user.id, next);
    await audit(args.revoke ? "admin.revoked" : "admin.granted", user.email, {
      userId: user.id,
      via: "cli",
      roleIds: next,
    });
    console.log(`${user.email} is now ${next.includes("admin") ? "an admin" : "a normal user"}.`);
  },
  // Break-glass twin of POST /api/admin/users/:id/mfa-reset, for when no admin can sign in
  // (for example the only owner lost their phone after the grace period). Same effect, same
  // audit entry and the same email to the person. Never prints codes or secrets.
  async "mfa-reset"(args) {
    const { sql, audit, access, accountsUrl } = setup(args, { change: true });
    const reason = String(args.reason ?? "")
      .trim()
      .slice(0, 300);
    if (reason.length < 5)
      throw new Error("--reason is required (say why, for example the ticket)");
    const user = await userByEmail(sql, emailArg(args));
    const had = await sql.query(`SELECT 1 FROM two_factor WHERE user_id = $1`, [user.id]);
    const keys = await sql.query(`SELECT 1 FROM passkey WHERE user_id = $1`, [user.id]);
    await sql.query(`DELETE FROM two_factor WHERE user_id = $1`, [user.id]);
    await sql.query(`DELETE FROM passkey WHERE user_id = $1`, [user.id]);
    await sql.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [user.id]);
    await sql.query(`DELETE FROM session WHERE user_id = $1`, [user.id]);
    await audit("mfa.reset", user.email, {
      userId: user.id,
      reason,
      hadTotp: had.length > 0,
      passkeysRemoved: keys.length,
      via: "cli",
    });
    const resendKey = args["resend-key-file"]
      ? readFileSync(args["resend-key-file"], "utf8").trim()
      : process.env.RESEND_API_KEY?.trim();
    if (resendKey) {
      await sendAndLogMail(
        {
          ACCOUNTS_URL: accountsUrl,
          RESEND_API_KEY: resendKey,
          EMAIL_FROM: process.env.EMAIL_FROM || "LifeSmart <accounts@lifesmartfinance.com>",
        },
        {
          to: user.email,
          subject: "Your LifeSmart two-step sign-in was reset",
          heading: "Two-step sign-in was reset",
          body: "A LifeSmart administrator removed the authenticator app and passkeys on your account and signed you out everywhere, after a support request. Sign in again and set them up on the Security page. If you did not ask for this, contact LifeSmart straight away.",
          action: { label: "Open Security", url: `${accountsUrl}/security` },
          template: "other",
        },
        fetch,
        access,
        { userId: user.id, via: "cli_mfa_reset" },
      );
      console.log(`Emailed ${user.email}.`);
    } else {
      console.log(
        "No RESEND_API_KEY or --resend-key-file: tell the person yourself, no email was sent.",
      );
    }
    console.log(
      `Reset two-step sign-in for ${user.email}: ${had.length ? "authenticator app" : "no authenticator app"}, ${keys.length} passkey(s) removed, signed out everywhere.`,
    );
  },
  async "mfa-status"(args) {
    const { sql } = setup(args, { change: false });
    const rows = await sql.query(
      `SELECT u.email, u.role, coalesce(u.two_factor_enabled, false) AS totp,
              (SELECT count(*) FROM passkey p WHERE p.user_id = u.id)::int AS passkeys,
              g.started_at
       FROM "user" u LEFT JOIN mfa_grace g ON g.user_id = u.id
       WHERE coalesce(u.banned, false) = false
         AND (u.role = 'admin' OR g.user_id IS NOT NULL
              OR coalesce(u.two_factor_enabled, false)
              OR EXISTS (SELECT 1 FROM passkey p WHERE p.user_id = u.id))
       ORDER BY u.email`,
    );
    for (const r of rows) {
      const factors = [
        r.totp ? "authenticator app" : null,
        r.passkeys ? `${r.passkeys} passkey(s)` : null,
      ]
        .filter(Boolean)
        .join(" + ");
      console.log(
        `${r.email}  ${factors || "no second step"}${r.started_at ? `  grace started ${day(r.started_at)}` : ""}`,
      );
    }
    console.log(
      "Who is required comes from roles and permissions: see /admin (Two-step sign-in compliance).",
    );
  },
  async roles(args) {
    const { access } = setup(args, { change: false });
    const roles = await access.listRoles();
    for (const r of roles) {
      console.log(
        `${r.id}  ${r.name}${r.isSystem ? "  (default)" : ""}  ${r.permissions.length} permissions`,
      );
    }
  },
  async "set-roles"(args) {
    const { sql, audit, access } = setup(args, { change: true });
    const email = emailArg(args);
    const users = await sql.query(`SELECT id, email, role FROM "user" WHERE email = $1`, [email]);
    const roleIds = await resolveRoles(access, args);
    if (users[0]) {
      const u = users[0];
      const previous = await access.getUserRoleIds(u.id);
      const blocked = guardRoleAssignment({
        email: u.email,
        nextRoleIds: roleIds,
        previousRoleIds:
          u.role === "admin" || previous.includes("admin") || previous.includes("owner")
            ? [...new Set([...previous, "admin"])]
            : previous,
        adminCount: await access.countAdmins(),
        ownerCount: await access.countOwners(),
        actorIsAdmin: true,
        actorIsOwner: true,
        actorLevel: "owner",
      });
      if (blocked) throw new Error(blocked.error);
      await access.setUserRoleIds(u.id, roleIds);
      await audit("roles.updated", email, {
        userId: u.id,
        via: "cli",
        from: previous,
        to: roleIds,
      });
      console.log(`Set roles for ${email}: ${roleIds.join(", ") || "(none)"}.`);
      return;
    }
    const invites = await sql.query(
      `SELECT id FROM invite WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [email],
    );
    if (invites[0]) {
      if (roleIds.includes("admin"))
        throw new Error(
          "Only assign Admin on an existing account, or after a careful invite from an admin.",
        );
      await access.setInviteRoleIds(invites[0].id, roleIds);
      await audit("invite.roles-set", email, { inviteId: invites[0].id, via: "cli", roleIds });
      console.log(
        `No account yet for ${email}. Set roles ${roleIds.join(", ") || "(none)"} on their pending invite.`,
      );
      return;
    }
    throw new Error(`no account or pending invite for ${email}`);
  },
  async "set-override"(args) {
    const { audit, access, sql } = setup(args, { change: true });
    const email = emailArg(args);
    if (isAlwaysOwnerEmail(email) || isProtectedAdminEmail(email)) {
      throw new Error("Don't add overrides on an always-owner account.");
    }
    const users = await sql.query(`SELECT id, email FROM "user" WHERE email = $1`, [email]);
    if (!users[0]) throw new Error(`no account for ${email}`);
    const permission = String(args.permission ?? "");
    if (!isPermissionKey(permission)) throw new Error("--permission must be a catalogue key");
    const effect = args.effect;
    if (effect !== "grant" && effect !== "deny") throw new Error("--effect must be grant or deny");
    const reason = args.reason ? String(args.reason).trim().slice(0, 200) : null;
    if (args.remove) {
      await access.deleteOverride(users[0].id, permission);
      await audit("override.deleted", email, { userId: users[0].id, via: "cli", permission });
      console.log(`Removed ${permission} override for ${email}.`);
      return;
    }
    await access.setOverride(users[0].id, { permission, effect, reason });
    await audit("override.set", email, {
      userId: users[0].id,
      via: "cli",
      permission,
      effect,
      reason,
    });
    console.log(`Set ${effect} ${permission} for ${email}.`);
  },
  async "seed-permissions"(args) {
    const { sql, audit, access } = setup(args, { change: true });
    await access.ensureSystemRoles();
    console.log("Default roles Admin, Leadership, Staff and Intern are in place.");
    if (!args["assign-defaults"]) return;
    const { CARLYN_EXTRA_GRANTS } = await import("../../../packages/permissions/src/index.ts");
    const assignments = [
      { email: "humzab1711@hotmail.com", roles: ["admin"] },
      { email: "ali@lifesmartfinance.com", roles: ["leadership"] },
      { email: "carlynlowkee@gmail.com", roles: ["staff"] },
      { email: "paras@celestify.com", roles: ["leadership"] },
      { email: "mariiakovalenko09@gmail.com", roles: ["intern"] },
      { email: "bassilsleit3@gmail.com", roles: ["intern"] },
      { email: "zara.cicek7@gmail.com", roles: ["intern"] },
      { email: "farisalaun@gmail.com", roles: ["intern"] },
    ];
    for (const row of assignments) {
      const users = await sql.query(`SELECT id, email, role FROM "user" WHERE lower(email) = $1`, [
        row.email,
      ]);
      if (users[0]) {
        const previous = await access.getUserRoleIds(users[0].id);
        const next = [...new Set([...previous, ...row.roles])];
        await access.setUserRoleIds(users[0].id, next);
        await audit("roles.updated", users[0].email, {
          userId: users[0].id,
          via: "seed",
          from: previous,
          to: next,
        });
        console.log(`Assigned ${next.join(", ")} to ${users[0].email}.`);
        continue;
      }
      const invites = await sql.query(
        `SELECT id FROM invite WHERE lower(email) = $1 AND accepted_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
        [row.email],
      );
      if (invites[0]) {
        const previous = await access.getInviteRoleIds(invites[0].id);
        const next = [...new Set([...previous, ...row.roles])];
        await access.setInviteRoleIds(invites[0].id, next);
        await audit("invite.roles-set", row.email, {
          inviteId: invites[0].id,
          via: "seed",
          roleIds: next,
        });
        console.log(`No account for ${row.email}; set ${next.join(", ")} on their pending invite.`);
        continue;
      }
      console.log(`Skipped ${row.email}: no account or pending invite.`);
    }
    const carlyn = await sql.query(
      `SELECT id, email FROM "user" WHERE lower(email) = 'carlynlowkee@gmail.com'`,
    );
    if (carlyn[0]) {
      for (const permission of CARLYN_EXTRA_GRANTS) {
        await access.setOverride(carlyn[0].id, {
          permission,
          effect: "grant",
          reason: "EA to the CEO",
        });
      }
      await audit("override.set", carlyn[0].email, {
        userId: carlyn[0].id,
        via: "seed",
        grants: CARLYN_EXTRA_GRANTS,
        reason: "EA to the CEO",
      });
      console.log(`Granted Carlyn's Staff extras (${CARLYN_EXTRA_GRANTS.length} permissions).`);
    }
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
