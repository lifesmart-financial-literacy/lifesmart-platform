import { wantsEmail } from "../email-choices";
import {
  DEFAULT_AUDIT_RETENTION_DAYS,
  DEFAULT_EMAIL_RETENTION_DAYS,
  clampRetentionDays,
  decodeLogCursor,
  pageRows,
} from "../log-query";
import {
  type NeonTools,
  type Part,
  type Row,
  toAuditRow,
  toEmailLog,
  toLogSettings,
} from "./shared";
import type { Sql } from "../db";
import type { Wording } from "../email-wording";
import { copiedTo } from "../governance/audit-chain";
import { currentRequestId } from "../observability";
import { loadBrand } from "../orgs/brand";

/** Friendly names for Firebase projects behind the custom-token bridge. */
const FIREBASE_APPS: Record<string, string> = {
  "lifesmart-home": "LifeSmart Home",
  "lifesmart-investing-tool": "Financial Quiz",
  "lifesmart-investing-staging": "Financial Quiz (staging)",
};

/** The admin audit log, the email log and how long both are kept. */
export function neonRecords({
  env,
  sql,
}: NeonTools): Part<
  | "audit"
  | "listAudit"
  | "listAuditPage"
  | "countRecentActions"
  | "linkedApps"
  | "emailWording"
  | "orgBrand"
  | "isSuppressed"
  | "wantsEmail"
  | "listLauncherClients"
  | "recordEmail"
  | "listEmails"
  | "listEmailsPage"
  | "getLogSettings"
  | "setLogSettings"
  | "purgeExpiredLogs"
  | "getEmail"
  | "updateEmailStatus"
> {
  return {
    async audit(e) {
      await sql.query(
        `INSERT INTO audit_log (id, actor_id, actor_email, action, target, detail, ip, request_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          e.id ?? crypto.randomUUID(),
          e.actorId,
          e.actorEmail,
          e.action,
          e.target ?? null,
          e.detail ? JSON.stringify(e.detail) : null,
          e.ip ?? null,
          e.requestId ?? currentRequestId(),
        ],
      );
    },
    async listAudit(limit = 50, cursor) {
      const page = await this.listAuditPage({
        q: "",
        actor: "",
        action: "",
        target: "",
        from: null,
        to: null,
        cursor: decodeLogCursor(cursor ?? null),
        limit,
      });
      return page.rows;
    },
    async listAuditPage(filter) {
      const conditions: string[] = [];
      const params: unknown[] = [];
      const add = (val: unknown) => {
        params.push(val);
        return `$${params.length}`;
      };
      if (filter.actor) {
        const p = add(filter.actor.toLowerCase());
        conditions.push(
          `(lower(coalesce(actor_id, '')) = ${p} OR lower(coalesce(actor_email, '')) = ${p} OR lower(coalesce(actor_email, '')) LIKE ${add("%" + filter.actor.toLowerCase().replace(/[%_\\]/g, "\\$&") + "%")})`,
        );
      }
      if (filter.action) {
        conditions.push(`action = ${add(filter.action)}`);
      }
      if (filter.target) {
        const needle = filter.target.toLowerCase();
        const exact = add(needle);
        const like = add("%" + needle.replace(/[%_\\]/g, "\\$&") + "%");
        conditions.push(
          `(lower(coalesce(target, '')) = ${exact} OR lower(coalesce(target, '')) LIKE ${like} OR lower(coalesce(detail->>'userId', '')) = ${exact} OR lower(coalesce(detail->>'organisationId', '')) = ${exact} OR lower(coalesce(detail->>'slug', '')) = ${exact})`,
        );
      }
      if (filter.from) conditions.push(`created_at >= ${add(filter.from.toISOString())}`);
      if (filter.to) conditions.push(`created_at < ${add(filter.to.toISOString())}`);
      if (filter.q) {
        const like = add("%" + filter.q.toLowerCase().replace(/[%_\\]/g, "\\$&") + "%");
        conditions.push(
          `(lower(coalesce(actor_email, '')) LIKE ${like} OR lower(action) LIKE ${like} OR lower(coalesce(target, '')) LIKE ${like} OR lower(coalesce(request_id, '')) LIKE ${like} OR lower(coalesce(detail::text, '')) LIKE ${like})`,
        );
      }
      if (filter.cursor) {
        const at = add(filter.cursor.at);
        const id = add(filter.cursor.id);
        conditions.push(`(created_at, id) < (${at}::timestamptz, ${id})`);
      }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      params.push(filter.limit + 1);
      const rows = (await sql.query(
        `SELECT * FROM audit_log ${where} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
        params,
      )) as Row[];
      return pageRows(rows.map(toAuditRow), filter.limit);
    },
    async countRecentActions(actorId, seconds) {
      const rows = (await sql.query(
        `SELECT count(*)::int AS n FROM audit_log
         WHERE actor_id = $1 AND created_at > now() - make_interval(secs => $2)
           AND action <> 'view_as.page' AND action NOT LIKE 'mcp.%' AND coalesce(detail->>'bulk', '') <> 'true'`,
        [actorId, seconds],
      )) as { n: number }[];
      return rows[0]?.n ?? 0;
    },
    async linkedApps(userId) {
      const oidc = (await sql
        .query(
          `SELECT DISTINCT c.client_id, c.name FROM oauth_client c
         WHERE c.client_id IN (
           SELECT client_id FROM oauth_refresh_token WHERE user_id = $1
           UNION SELECT client_id FROM oauth_access_token WHERE user_id = $1)
         ORDER BY c.name`,
          [userId],
        )
        .catch(() => [])) as Row[];
      const fb = (await sql.query(
        `SELECT project_id FROM firebase_link WHERE user_id = $1 ORDER BY project_id`,
        [userId],
      )) as Row[];
      return [
        ...oidc.map((r) => ({
          id: r.client_id as string,
          name: r.name as string,
          kind: "oidc" as const,
        })),
        ...fb.map((r) => ({
          id: r.project_id as string,
          name: FIREBASE_APPS[r.project_id as string] ?? (r.project_id as string),
          kind: "firebase" as const,
        })),
      ];
    },
    async emailWording(id, organisationId) {
      const rows = await sql.query(
        `SELECT DISTINCT ON (organisation_id) organisation_id, content FROM email_wording
         WHERE wording = $1 AND (organisation_id IS NULL OR organisation_id = $2)
         ORDER BY organisation_id, created_at DESC`,
        [id, organisationId],
      );
      const pick = (own: boolean) =>
        rows.find((r) => (r.organisation_id !== null) === own)?.content as Wording | null;
      return pick(true) ?? pick(false) ?? null;
    },
    orgBrand: (organisationId) => loadBrand(sql, organisationId),
    async isSuppressed(email) {
      const rows = await sql.query(`SELECT 1 FROM email_suppression WHERE email = lower($1)`, [
        email.trim(),
      ]);
      return rows.length > 0;
    },
    wantsEmail: (email, choice, inviteId) => wantsEmail(sql, email, choice, inviteId),
    async listLauncherClients() {
      const rows = (await sql
        .query(
          `SELECT client_id, name, uri, icon, metadata, redirect_uris, disabled
           FROM oauth_client
           WHERE coalesce(disabled, false) = false
           ORDER BY name, client_id`,
          [],
        )
        .catch(() => [])) as Row[];
      return rows.map((r) => ({
        clientId: r.client_id as string,
        name: (r.name as string) ?? null,
        uri: (r.uri as string) ?? null,
        icon: (r.icon as string) ?? null,
        metadata: r.metadata ?? null,
        redirectUris: (r.redirect_uris as string[]) ?? [],
        disabled: Boolean(r.disabled),
      }));
    },
    async recordEmail(input) {
      const id = crypto.randomUUID();
      const sentAt = (input.sentAt ?? new Date()).toISOString();
      const rows = (await sql.query(
        `INSERT INTO email_log (id, to_email, from_email, subject, template, resend_id, message_id, status, error, meta, sent_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
         ON CONFLICT (resend_id) DO UPDATE SET status = EXCLUDED.status, message_id = COALESCE(EXCLUDED.message_id, email_log.message_id), updated_at = now()
         RETURNING *`,
        [
          id,
          input.toEmail,
          input.fromEmail ?? null,
          input.subject,
          input.template,
          input.resendId ?? null,
          input.messageId ?? null,
          input.status,
          input.error ?? null,
          input.meta ? JSON.stringify(input.meta) : null,
          sentAt,
        ],
      )) as Row[];
      return toEmailLog(rows[0]!);
    },
    async listEmails(limit = 50, cursor) {
      const page = await this.listEmailsPage({
        q: "",
        status: "",
        to: "",
        from: null,
        toDate: null,
        cursor: decodeLogCursor(cursor ?? null),
        limit,
      });
      return page.rows;
    },
    async listEmailsPage(filter) {
      const conditions: string[] = [];
      const params: unknown[] = [];
      const add = (val: unknown) => {
        params.push(val);
        return `$${params.length}`;
      };
      if (filter.status && filter.status !== "all") {
        conditions.push(`lower(status) = ${add(filter.status.toLowerCase())}`);
      }
      if (filter.to) {
        const needle = filter.to.toLowerCase();
        conditions.push(
          `(lower(to_email) = ${add(needle)} OR lower(to_email) LIKE ${add("%" + needle.replace(/[%_\\]/g, "\\$&") + "%")})`,
        );
      }
      if (filter.from) conditions.push(`sent_at >= ${add(filter.from.toISOString())}`);
      if (filter.toDate) conditions.push(`sent_at < ${add(filter.toDate.toISOString())}`);
      if (filter.q) {
        const like = add("%" + filter.q.toLowerCase().replace(/[%_\\]/g, "\\$&") + "%");
        conditions.push(
          `(lower(to_email) LIKE ${like} OR lower(coalesce(from_email, '')) LIKE ${like} OR lower(subject) LIKE ${like} OR lower(template) LIKE ${like} OR lower(status) LIKE ${like} OR lower(coalesce(error, '')) LIKE ${like})`,
        );
      }
      if (filter.cursor) {
        const at = add(filter.cursor.at);
        const id = add(filter.cursor.id);
        conditions.push(`(sent_at, id) < (${at}::timestamptz, ${id})`);
      }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      params.push(filter.limit + 1);
      const rows = (await sql.query(
        `SELECT * FROM email_log ${where} ORDER BY sent_at DESC, id DESC LIMIT $${params.length}`,
        params,
      )) as Row[];
      return pageRows(rows.map(toEmailLog), filter.limit);
    },
    async getLogSettings() {
      const rows = (await sql.query(
        `SELECT * FROM log_settings WHERE id = 'default'`,
        [],
      )) as Row[];
      return toLogSettings(rows[0]);
    },
    async setLogSettings(patch, updatedBy) {
      const current = await this.getLogSettings();
      const next = {
        auditRetentionDays: clampRetentionDays(
          patch.auditRetentionDays ?? current.auditRetentionDays,
          DEFAULT_AUDIT_RETENTION_DAYS,
        ),
        emailRetentionDays: clampRetentionDays(
          patch.emailRetentionDays ?? current.emailRetentionDays,
          DEFAULT_EMAIL_RETENTION_DAYS,
        ),
      };
      const rows = (await sql.query(
        `INSERT INTO log_settings (id, audit_retention_days, email_retention_days, updated_at, updated_by)
         VALUES ('default', $1, $2, now(), $3)
         ON CONFLICT (id) DO UPDATE SET
           audit_retention_days = EXCLUDED.audit_retention_days,
           email_retention_days = EXCLUDED.email_retention_days,
           updated_at = now(),
           updated_by = EXCLUDED.updated_by
         RETURNING *`,
        [next.auditRetentionDays, next.emailRetentionDays, updatedBy],
      )) as Row[];
      return toLogSettings(rows[0]);
    },
    async purgeExpiredLogs() {
      const settings = await this.getLogSettings();
      // Rows still waiting to be copied elsewhere stay until they have been.
      const [audit] = (await sql.query(`SELECT purge_audit_log($1, $2) AS removed`, [
        settings.auditRetentionDays,
        await copiedTo(sql as Sql, env),
      ])) as Row[];
      const emails = (await sql.query(
        `DELETE FROM email_log WHERE sent_at < now() - make_interval(days => $1) RETURNING id`,
        [settings.emailRetentionDays],
      )) as Row[];
      await sql.query(`UPDATE log_settings SET last_purged_at = now() WHERE id = 'default'`, []);
      return { audit: Number(audit?.removed ?? 0), emails: emails.length };
    },
    async getEmail(id) {
      const rows = (await sql.query(`SELECT * FROM email_log WHERE id = $1 OR resend_id = $1`, [
        id,
      ])) as Row[];
      return rows[0] ? toEmailLog(rows[0]) : null;
    },
    async updateEmailStatus(resendId, status, extra) {
      const rows = (await sql.query(
        `UPDATE email_log SET status = $2, message_id = COALESCE($3, message_id), error = COALESCE($4, error), updated_at = now()
         WHERE resend_id = $1 RETURNING *`,
        [resendId, status, extra?.messageId ?? null, extra?.error ?? null],
      )) as Row[];
      return rows[0] ? toEmailLog(rows[0]) : null;
    },
  };
}
