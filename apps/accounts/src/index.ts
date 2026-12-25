import { neonAccessStore } from "./access";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { connect } from "./db";
import type { Env } from "./env";
import { runDueJobs } from "./jobs";
import { withRequestContext } from "./observability";

const app = createApp();

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => app.fetch(request, env, ctx),
  scheduled: (_event: ScheduledEvent, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(
      withRequestContext(
        { requestId: `cron-${crypto.randomUUID()}`, env, waitUntil: (p) => ctx.waitUntil(p) },
        () =>
          runDueJobs({
            env,
            sql: connect(env),
            access: neonAccessStore(env),
            fetch: (...args) => fetch(...args),
            auth: createAuth(env),
          }),
      ),
    );
  },
};
