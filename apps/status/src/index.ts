import { DurableObject } from "cloudflare:workers";
import type { Settings } from "./app";
import { handle, round } from "./app";
import type { Db } from "./monitor";
import { MonitorStore } from "./monitor";

export interface Env extends Settings {
  MONITOR: DurableObjectNamespace<Monitor>;
}

/** The one place results are kept. It has its own storage, so there is no database to lose. */
export class Monitor extends DurableObject<Env> {
  private store: MonitorStore;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new MonitorStore(ctx.storage.sql as unknown as Db, env.STATUS_URL);
  }

  async round() {
    await round(this.store, this.env, (url, init) => fetch(url, init));
  }

  override fetch(request: Request) {
    return handle(request, this.store, this.env);
  }
}

const monitor = (env: Env) => env.MONITOR.get(env.MONITOR.idFromName("accounts"));

export default {
  fetch: (request, env) => monitor(env).fetch(request),
  scheduled: (_event, env) => monitor(env).round(),
} satisfies ExportedHandler<Env>;
