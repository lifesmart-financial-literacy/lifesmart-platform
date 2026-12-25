import {
  DEFAULT_ONBOARDING_SETTINGS,
  type OnboardingSettings,
  type ResourceLink,
} from "../onboarding";
import {
  type NeonTools,
  type Part,
  type Row,
  d,
  decodeListCursor,
  finishInvites,
  toInvite,
  toOnboardingSettings,
  toProgress,
} from "./shared";

const STATUS = `CASE WHEN accepted_at IS NOT NULL THEN 'accepted' WHEN revoked_at IS NOT NULL THEN 'revoked'
  WHEN expires_at <= now() THEN 'expired' ELSE 'pending' END`;
const MATCHES = `(lower(email) LIKE $1 OR lower(coalesce(name, '')) LIKE $1)
  AND ($2 = '' OR coalesce(organisation_id, 'staff') = $2)`;
const like = (q: string) => `%${q.toLowerCase().replace(/[%_\\]/g, "\\$&")}%`;

/** Invitations, onboarding progress and allowed domains. */
export function neonInvites({
  sql,
  orgs,
  one,
}: NeonTools): Part<
  | "createInvite"
  | "refreshInvite"
  | "revokeInvite"
  | "getInvite"
  | "findInviteByTokenHash"
  | "findPendingInviteByEmail"
  | "acceptInvites"
  | "listInvites"
  | "countInvites"
  | "countPendingInvites"
  | "markInviteReminded"
  | "getOnboardingSettings"
  | "updateOnboardingSettings"
  | "markReminderSweep"
  | "getOnboardingProgress"
  | "setOnboardingProgress"
  | "listAdminEmails"
  | "listDomains"
  | "addDomain"
  | "removeDomain"
  | "isDomainAllowed"
> {
  return {
    async createInvite(i) {
      if (i.principal === "external" && i.organisationId)
        await orgs.assertCapacity(i.organisationId);
      // One live invite per email: older pending ones stop working.
      await sql.query(
        `UPDATE invite SET revoked_at = now() WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [i.email],
      );
      const id = crypto.randomUUID();
      const invite = (await one(
        `INSERT INTO invite (
           id, email, name, token_hash, invited_by, expires_at, job_title, employee_type,
           organisation_id, org_role, principal, message, valid_days
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
        [
          id,
          i.email,
          i.name,
          i.tokenHash,
          i.invitedBy,
          i.expiresAt.toISOString(),
          i.jobTitle ?? null,
          i.employeeType ?? null,
          i.organisationId ?? null,
          i.orgRole ?? null,
          i.principal ?? "employee",
          i.message ?? null,
          i.validDays ?? null,
        ],
      ))!;
      if (i.roleIds?.length) await this.setInviteRoleIds(id, i.roleIds);
      return { ...invite, roleIds: i.roleIds ?? [] };
    },
    refreshInvite: (id, tokenHash, expiresAt) =>
      one(
        `UPDATE invite SET token_hash = $2, expires_at = $3, sent_at = now()
         WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING *`,
        [id, tokenHash, expiresAt.toISOString()],
      ),
    revokeInvite: (id) =>
      one(
        `UPDATE invite SET revoked_at = now() WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING *`,
        [id],
      ),
    getInvite: (id) => one(`SELECT * FROM invite WHERE id = $1`, [id]),
    findInviteByTokenHash: (h) => one(`SELECT * FROM invite WHERE token_hash = $1`, [h]),
    findPendingInviteByEmail: (email) =>
      one(
        `SELECT * FROM invite WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL
         AND expires_at > now() ORDER BY created_at DESC LIMIT 1`,
        [email],
      ),
    async acceptInvites(email, userId, inviteId) {
      const accepted = (await sql.query(
        `UPDATE invite SET accepted_at = now(), accepted_user_id = $2
         WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL
           AND ($3::text IS NULL OR id = $3)
         RETURNING id, email, name, invited_by, job_title, employee_type, created_at,
                   organisation_id, org_role, principal`,
        [email, userId, inviteId ?? null],
      )) as Row[];
      if (!accepted.length) return [];
      await sql.query(
        `UPDATE "user" u SET
           job_title = COALESCE(
             (SELECT job_title FROM invite WHERE accepted_user_id = $1 AND job_title IS NOT NULL ORDER BY created_at DESC LIMIT 1),
             u.job_title
           ),
           employee_type = COALESCE(
             (SELECT employee_type FROM invite WHERE accepted_user_id = $1 AND employee_type IS NOT NULL ORDER BY created_at DESC LIMIT 1),
             u.employee_type
           )
         WHERE u.id = $1`,
        [userId],
      );
      const ids = accepted.map((r) => r.id as string);
      const ph = ids.map((_, i) => `$${i + 1}`).join(", ");
      const roleRows = ids.length
        ? ((await sql.query(
            `SELECT invite_id, role_id FROM invite_role WHERE invite_id IN (${ph})`,
            ids,
          )) as Row[])
        : [];
      const rolesByInvite = new Map<string, string[]>();
      for (const row of roleRows) {
        const inviteId = row.invite_id as string;
        const list = rolesByInvite.get(inviteId) ?? [];
        list.push(row.role_id as string);
        rolesByInvite.set(inviteId, list);
      }
      const allRoleIds = [...new Set(roleRows.map((r) => r.role_id as string))];
      if (allRoleIds.length) {
        const current = await this.getUserRoleIds(userId);
        await this.setUserRoleIds(userId, [...new Set([...current, ...allRoleIds])]);
      }
      const summaries = accepted.map((r) => ({
        id: r.id as string,
        email: r.email as string,
        name: (r.name as string) ?? null,
        invitedBy: (r.invited_by as string) ?? null,
        roleIds: rolesByInvite.get(r.id as string) ?? [],
        organisationId: (r.organisation_id as string) ?? null,
        orgRole:
          r.org_role === "owner" || r.org_role === "admin" || r.org_role === "member"
            ? r.org_role
            : null,
        principal: r.principal === "external" ? ("external" as const) : ("employee" as const),
      }));
      await finishInvites(this, userId, email, summaries);
      return summaries;
    },
    async listInvites(limit = 200, cursor, q = "", filter = {}) {
      const cur = decodeListCursor(cursor);
      const params: unknown[] = [like(q), filter.organisationId ?? "", filter.status ?? "", limit];
      let where = `WHERE ${MATCHES} AND ($3 = '' OR ${STATUS} = $3)`;
      if (cur) {
        where += ` AND (created_at, id) < ($5::timestamptz, $6)`;
        params.push(cur.at.toISOString(), cur.id);
      }
      const rows = (await sql.query(
        `SELECT * FROM invite ${where} ORDER BY created_at DESC, id DESC LIMIT $4`,
        params,
      )) as Row[];
      const invites = rows.map(toInvite);
      const roleMap = await this.getInvitesRoleIds(invites.map((i) => i.id));
      return invites.map((i) => ({ ...i, roleIds: roleMap.get(i.id) ?? [] }));
    },
    async countInvites(q = "", organisationId) {
      const rows = await sql.query(
        `SELECT ${STATUS} AS status, count(*)::int AS n FROM invite WHERE ${MATCHES} GROUP BY 1`,
        [like(q), organisationId ?? ""],
      );
      return {
        ...{ pending: 0, accepted: 0, expired: 0, revoked: 0 },
        ...Object.fromEntries(rows.map((r) => [r.status, Number(r.n)])),
      };
    },
    async countPendingInvites() {
      const rows = (await sql.query(
        `SELECT count(*)::int AS n FROM invite
         WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()`,
        [],
      )) as { n: number }[];
      return rows[0]?.n ?? 0;
    },
    markInviteReminded: (id, when = new Date()) =>
      one(
        `UPDATE invite SET last_reminded_at = $2, sent_at = $2
         WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING *`,
        [id, when.toISOString()],
      ),
    async getOnboardingSettings() {
      const rows = (await sql.query(
        `SELECT * FROM onboarding_settings WHERE id = 'default'`,
        [],
      )) as Row[];
      if (!rows[0]) {
        await sql.query(
          `INSERT INTO onboarding_settings (id) VALUES ('default') ON CONFLICT DO NOTHING`,
          [],
        );
        return {
          ...DEFAULT_ONBOARDING_SETTINGS,
          resourceLinks: [...DEFAULT_ONBOARDING_SETTINGS.resourceLinks],
        };
      }
      return toOnboardingSettings(rows[0]);
    },
    async updateOnboardingSettings(patch, updatedBy) {
      const current = await this.getOnboardingSettings();
      const next: OnboardingSettings = {
        ...current,
        ...patch,
        resourceLinks: patch.resourceLinks ? [...patch.resourceLinks] : current.resourceLinks,
        updatedAt: new Date(),
        updatedBy,
      };
      await sql.query(
        `INSERT INTO onboarding_settings (
           id, welcome_email, checklist, apps_directory, admin_notification,
           invite_reminders, invite_expiry, invite_expiry_days, resource_links,
           reminders_last_sweep_at, updated_at, updated_by
         ) VALUES (
           'default', $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, now(), $10
         )
         ON CONFLICT (id) DO UPDATE SET
           welcome_email = EXCLUDED.welcome_email,
           checklist = EXCLUDED.checklist,
           apps_directory = EXCLUDED.apps_directory,
           admin_notification = EXCLUDED.admin_notification,
           invite_reminders = EXCLUDED.invite_reminders,
           invite_expiry = EXCLUDED.invite_expiry,
           invite_expiry_days = EXCLUDED.invite_expiry_days,
           resource_links = EXCLUDED.resource_links,
           updated_at = now(),
           updated_by = EXCLUDED.updated_by`,
        [
          next.welcomeEmail,
          next.checklist,
          next.appsDirectory,
          next.adminNotification,
          next.inviteReminders,
          next.inviteExpiry,
          next.inviteExpiryDays,
          JSON.stringify(next.resourceLinks as ResourceLink[]),
          current.remindersLastSweepAt?.toISOString() ?? null,
          updatedBy,
        ],
      );
      return this.getOnboardingSettings();
    },
    async markReminderSweep(when = new Date()) {
      await sql.query(
        `INSERT INTO onboarding_settings (id, reminders_last_sweep_at, updated_at)
         VALUES ('default', $1, now())
         ON CONFLICT (id) DO UPDATE SET reminders_last_sweep_at = EXCLUDED.reminders_last_sweep_at`,
        [when.toISOString()],
      );
    },
    async getOnboardingProgress(userId) {
      const rows = (await sql.query(`SELECT * FROM onboarding_progress WHERE user_id = $1`, [
        userId,
      ])) as Row[];
      return toProgress(userId, rows[0]);
    },
    async setOnboardingProgress(userId, patch) {
      const current = await this.getOnboardingProgress(userId);
      const next = {
        profileDone: patch.profileDone ?? current.profileDone,
        securityDone: patch.securityDone ?? current.securityDone,
        appsDone: patch.appsDone ?? current.appsDone,
        dismissedAt: patch.dismissedAt !== undefined ? patch.dismissedAt : current.dismissedAt,
      };
      await sql.query(
        `INSERT INTO onboarding_progress (
           user_id, profile_done, security_done, apps_done, dismissed_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (user_id) DO UPDATE SET
           profile_done = EXCLUDED.profile_done,
           security_done = EXCLUDED.security_done,
           apps_done = EXCLUDED.apps_done,
           dismissed_at = EXCLUDED.dismissed_at,
           updated_at = now()`,
        [
          userId,
          next.profileDone,
          next.securityDone,
          next.appsDone,
          next.dismissedAt?.toISOString() ?? null,
        ],
      );
      return this.getOnboardingProgress(userId);
    },
    async listAdminEmails() {
      const rows = (await sql.query(
        `SELECT DISTINCT lower(u.email) AS email
         FROM "user" u
         WHERE coalesce(u.banned, false) = false
           AND EXISTS (
             SELECT 1 FROM user_role ur
             WHERE ur.user_id = u.id AND ur.role_id IN ('admin', 'owner')
           )
         ORDER BY 1`,
        [],
      )) as Row[];
      return rows.map((r) => r.email as string).filter(Boolean);
    },
    async listDomains() {
      const rows = (await sql.query(
        `SELECT domain, note, created_at FROM allowed_domain ORDER BY domain`,
        [],
      )) as Row[];
      return rows.map((r) => ({
        domain: r.domain as string,
        note: (r.note as string) ?? null,
        createdAt: d(r.created_at)!,
      }));
    },
    async addDomain(domain, note, createdBy) {
      await sql.query(
        `INSERT INTO allowed_domain (domain, note, created_by) VALUES ($1, $2, $3)
         ON CONFLICT (domain) DO UPDATE SET note = EXCLUDED.note`,
        [domain, note, createdBy],
      );
    },
    async removeDomain(domain) {
      const rows = (await sql.query(
        `DELETE FROM allowed_domain WHERE domain = $1 RETURNING domain`,
        [domain],
      )) as Row[];
      return rows.length > 0;
    },
    async isDomainAllowed(domain) {
      if (!domain) return false;
      const rows = (await sql.query(`SELECT 1 FROM allowed_domain WHERE domain = $1`, [
        domain,
      ])) as Row[];
      return rows.length > 0;
    },
  };
}
