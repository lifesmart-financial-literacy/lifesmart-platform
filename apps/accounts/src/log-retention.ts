import { neonAccessStore } from "./access";
import type { Env } from "./env";

/** Daily Worker cron: drop audit and email rows older than the retention setting. */
export async function runScheduledLogPurge(env: Env): Promise<{ audit: number; emails: number }> {
  const access = neonAccessStore(env);
  const result = await access.purgeExpiredLogs();
  await access.audit({
    actorId: null,
    actorEmail: "system",
    action: "logs.purged",
    target: "logs",
    detail: result,
  });
  return result;
}
