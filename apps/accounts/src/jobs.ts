import { chaseBilling, reconcileBilling } from "./billing/sync";
import { watchBackups } from "./governance/backups";
import { resealSecrets, rotateSigningKeys } from "./secrets";
import type { AccessStore } from "./access";
import type { Sql } from "./db";
import type { Env } from "./env";
import { errorFields, log, reportError } from "./observability";
import { maybeSendInviteReminders } from "./onboarding-flow";
import { purgeExpiredData } from "./retention";
import { eraseLeavers } from "./governance/erase";
import { finishDeletions } from "./governance/deletion";
import { sendWeeklySummaries } from "./orgs/weekly";
import { checkAuditLog, copyAuditLog } from "./governance/audit-chain";
import { runReviews } from "./governance/reviews";
import { warnKeysEnding } from "./developer/alerts";
import { deliverWebhooks } from "./developer/webhooks";
import { closeLeavers } from "./admin/leavers";
import { recheckDomains } from "./orgs/domains";
import { syncDirectories } from "./orgs/rosters";
import { warnSeats, warnToolsEnding, watchDelivery } from "./admin/reminders";
import type { Auth } from "./auth";

/**
 * Everything that runs on the clock. The Worker cron fires hourly and each job decides whether
 * it is due, so adding a job never needs a new cron trigger.
 */
export interface JobContext {
  env: Env;
  sql: Sql;
  access: AccessStore;
  fetch: typeof fetch;
  auth: Auth;
}

export interface Job {
  name: string;
  title: string;
  everyHours: number;
  run: (ctx: JobContext) => Promise<Record<string, unknown>>;
}

export const JOBS: Job[] = [
  {
    name: "invite-reminders",
    title: "Remind people about pending invites",
    everyHours: 6,
    run: ({ env, access, fetch }) => maybeSendInviteReminders(env, access, fetch),
  },
  {
    name: "leavers",
    title: "Close accounts on their leaving date",
    everyHours: 1,
    run: closeLeavers,
  },
  {
    name: "deletions",
    title: "Delete accounts a week after their owner asked",
    everyHours: 1,
    run: finishDeletions,
  },
  {
    name: "weekly-summary",
    title: "Send Monday's summary to people who asked for it",
    everyHours: 1,
    run: (ctx) => sendWeeklySummaries(ctx),
  },
  {
    name: "tools-ending",
    title: "Warn organisations before a tool or trial ends",
    everyHours: 24,
    run: warnToolsEnding,
  },
  {
    name: "billing",
    title: "Check subscriptions and invoices with Stripe",
    everyHours: 1,
    run: reconcileBilling,
  },
  {
    name: "billing-reminders",
    title: "Chase late invoices and warn before a renewal",
    everyHours: 24,
    run: chaseBilling,
  },
  {
    name: "seats",
    title: "Warn organisations before they run out of seats",
    everyHours: 24,
    run: warnSeats,
  },
  {
    name: "domains",
    title: "Check that organisations still own their domains",
    everyHours: 24,
    run: recheckDomains,
  },
  {
    name: "directories",
    title: "Keep organisations' people in step with their own lists",
    everyHours: 1,
    run: syncDirectories,
  },
  {
    name: "email-delivery",
    title: "Check that emails are arriving",
    everyHours: 6,
    run: watchDelivery,
  },
  {
    name: "audit-copy",
    title: "Copy the audit log to monitoring and storage",
    everyHours: 1,
    run: copyAuditLog,
  },
  {
    name: "audit-check",
    title: "Check nobody has changed the audit log",
    everyHours: 24,
    run: checkAuditLog,
  },
  {
    name: "backups",
    title: "Check that the database is being backed up",
    everyHours: 6,
    run: watchBackups,
  },
  {
    name: "access-reviews",
    title: "Start access reviews and chase late ones",
    everyHours: 24,
    run: runReviews,
  },
  {
    name: "webhooks",
    title: "Send webhooks that are waiting",
    everyHours: 1,
    run: deliverWebhooks,
  },
  {
    name: "keys-ending",
    title: "Warn before an API key stops working",
    everyHours: 24,
    run: warnKeysEnding,
  },
  {
    name: "stored-secrets",
    title: "Move stored secrets to the newest key",
    everyHours: 1,
    run: resealSecrets,
  },
  {
    name: "signing-keys",
    title: "Replace the key that signs tokens for apps",
    everyHours: 24,
    run: rotateSigningKeys,
  },
  {
    name: "log-retention",
    title: "Remove old audit and email log rows",
    everyHours: 24,
    run: ({ access }) => access.purgeExpiredLogs(),
  },
  {
    name: "data-retention",
    title: "Remove expired sessions, tokens and events",
    everyHours: 24,
    run: ({ sql }) => purgeExpiredData(sql),
  },
  {
    name: "closed-accounts",
    title: "Delete the accounts of people who left long ago",
    everyHours: 24,
    run: eraseLeavers,
  },
];

export interface JobResult {
  name: string;
  outcome: "ok" | "failed" | "not-due";
}

const LOCK_MINUTES = 10;

/**
 * Takes the lock and checks the schedule in one statement, so two overlapping crons cannot both
 * run a job. A crashed run releases itself when the lock expires.
 */
async function claim(sql: Sql, job: Job, force: boolean): Promise<boolean> {
  const rows = await sql.query(
    `INSERT INTO job_state (name, locked_until, last_started_at)
     VALUES ($1, now() + make_interval(mins => $2), now())
     ON CONFLICT (name) DO UPDATE
       SET locked_until = EXCLUDED.locked_until, last_started_at = EXCLUDED.last_started_at
       WHERE job_state.locked_until < now()
         AND ($3 OR job_state.last_ok_at IS NULL
              OR job_state.last_ok_at < now() - make_interval(mins => $4))
     RETURNING name`,
    // Five minutes of slack, or an hourly cron that fires a second early skips a whole turn.
    [job.name, LOCK_MINUTES, force, job.everyHours * 60 - 5],
  );
  return rows.length > 0;
}

/** Runs every due job. One failing job never stops the others. */
export async function runDueJobs(
  ctx: JobContext,
  opts: { jobs?: Job[]; force?: boolean } = {},
): Promise<JobResult[]> {
  const results: JobResult[] = [];
  for (const job of opts.jobs ?? JOBS) {
    const startedAt = new Date();
    try {
      if (!(await claim(ctx.sql, job, Boolean(opts.force)))) {
        results.push({ name: job.name, outcome: "not-due" });
        continue;
      }
    } catch (error) {
      reportError(ctx.env, error, { route: `job:${job.name}` }, ctx.fetch);
      results.push({ name: job.name, outcome: "failed" });
      continue;
    }
    let detail: Record<string, unknown> | null = null;
    let failure: string | null = null;
    try {
      detail = await job.run(ctx);
      log("info", "job.finished", { job: job.name, ms: Date.now() - startedAt.getTime(), detail });
    } catch (error) {
      failure = String(errorFields(error).message).slice(0, 500);
      reportError(ctx.env, error, { route: `job:${job.name}` }, ctx.fetch);
    }
    results.push({ name: job.name, outcome: failure ? "failed" : "ok" });
    try {
      await ctx.sql.transaction([
        {
          text: `UPDATE job_state SET locked_until = now(), last_finished_at = now(), last_error = $2,
                   last_ok_at = CASE WHEN $2::text IS NULL THEN now() ELSE last_ok_at END
                 WHERE name = $1`,
          params: [job.name, failure],
        },
        {
          text: `INSERT INTO job_run (id, name, started_at, ok, detail, error)
                 VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
          params: [
            crypto.randomUUID(),
            job.name,
            startedAt.toISOString(),
            !failure,
            detail ? JSON.stringify(detail) : null,
            failure,
          ],
        },
      ]);
    } catch (error) {
      log("error", "job.record_failed", { job: job.name, ...errorFields(error) });
    }
  }
  return results;
}

/** Each job with its last run, for the staff system page. */
export async function jobStatus(sql: Sql, jobs: Job[] = JOBS) {
  const rows = await sql.query(`SELECT * FROM job_state`);
  const byName = new Map(rows.map((r) => [r.name, r]));
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return jobs.map((job) => {
    const row = byName.get(job.name);
    const lastOkAt = iso(row?.last_ok_at);
    return {
      name: job.name,
      title: job.title,
      everyHours: job.everyHours,
      lastOkAt,
      lastFinishedAt: iso(row?.last_finished_at),
      lastError: (row?.last_error as string | null) ?? null,
      // Two missed turns, plus the hour the cron itself can be out by.
      late: lastOkAt
        ? Date.now() - Date.parse(lastOkAt) > (job.everyHours * 2 + 1) * 3_600_000
        : false,
    };
  });
}
