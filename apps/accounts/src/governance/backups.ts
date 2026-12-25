import { mailOwners, once } from "../admin/reminders";
import type { JobContext } from "../jobs";
import type { Sql } from "../db";
import { ukDate } from "../ui/format";

/** Backups are daily. Two hours of slack, because scheduled runs often start late. */
const LATE_HOURS = 26;
/** A person restores one by hand every quarter (docs/infrastructure/backups.md). */
const TEST_DAYS = 100;

export interface BackupState {
  /** Null when there has never been one. */
  lastBackup: string | null;
  lastRestore: string | null;
  bytes: number | null;
  late: boolean;
  testLate: boolean;
}

export async function backupState(sql: Sql): Promise<BackupState> {
  const [row] = await sql.query(
    `SELECT b.finished_at AS backup, b.bytes, r.finished_at AS restore,
       coalesce(b.finished_at < now() - make_interval(hours => $1), true) AS late,
       coalesce(r.finished_at < now() - make_interval(days => $2), true) AS test_late
     FROM (SELECT 1) one
     LEFT JOIN LATERAL (SELECT finished_at, bytes FROM backup_run WHERE kind = 'backup'
       ORDER BY finished_at DESC LIMIT 1) b ON true
     LEFT JOIN LATERAL (SELECT finished_at FROM backup_run WHERE kind = 'restore'
       ORDER BY finished_at DESC LIMIT 1) r ON true`,
    [LATE_HOURS, TEST_DAYS],
  );
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return {
    lastBackup: iso(row?.backup),
    lastRestore: iso(row?.restore),
    bytes: row?.bytes == null ? null : Number(row.bytes),
    late: Boolean(row?.late),
    testLate: Boolean(row?.test_late),
  };
}

/**
 * Tells owners once a day while backups have stopped. Before the first one, Admin, System says so
 * instead: an email every day about something nobody has set up yet would only be ignored.
 */
export async function watchBackups(ctx: JobContext) {
  const state = await backupState(ctx.sql);
  if (!state.lastBackup || !state.late) return { late: 0 };
  if (await once(ctx.sql, `backup-late:${new Date().toISOString().slice(0, 10)}`)) {
    await mailOwners(ctx, "backup_late", "/admin/system", { date: ukDate(state.lastBackup) });
  }
  return { late: 1 };
}
