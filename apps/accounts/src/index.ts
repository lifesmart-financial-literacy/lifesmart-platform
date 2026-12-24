import { createApp } from "./app";
import type { Env } from "./env";
import { runScheduledLogPurge } from "./log-retention";

const app = createApp();

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => app.fetch(request, env, ctx),
  scheduled: (_event: ScheduledEvent, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(runScheduledLogPurge(env));
  },
};
