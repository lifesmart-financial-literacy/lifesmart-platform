import type { Fetch } from "./checks";
import type { Alert, MonitorStore } from "./monitor";

export interface AlertEnv {
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  ALERT_EMAILS?: string;
  ALERT_WEBHOOK_URL?: string;
}

type Send = (alert: Alert) => Promise<Response>;

/** Every way of telling somebody that has been set up. */
export function channels(env: AlertEnv, fetcher: Fetch): Map<string, Send> {
  const out = new Map<string, Send>();
  const signal = () => AbortSignal.timeout(10_000);
  const to = (env.ALERT_EMAILS ?? "").split(",").flatMap((a) => a.trim() || []);
  if (env.RESEND_API_KEY && to.length) {
    out.set("email", ({ id, at, subject, text }) =>
      fetcher("https://api.resend.com/emails", {
        method: "POST",
        signal: signal(),
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          "content-type": "application/json",
          // If the answer is lost on the way back, trying again does not send a second email.
          "idempotency-key": `status-${id}-${at}`,
        },
        body: JSON.stringify({ from: env.EMAIL_FROM, to, subject, text }),
      }),
    );
  }
  if (env.ALERT_WEBHOOK_URL) {
    out.set("webhook", ({ subject, text }) =>
      fetcher(env.ALERT_WEBHOOK_URL!, {
        method: "POST",
        signal: signal(),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: `${subject}\n${text}` }),
      }),
    );
  }
  return out;
}

/** Sends what is waiting. What fails stays, and is tried again at the next check. */
export async function sendAlerts(store: MonitorStore, env: AlertEnv, fetcher: Fetch, now: number) {
  const ways = channels(env, fetcher);
  for (const alert of store.waiting(now)) {
    if (!ways.size) {
      console.error(JSON.stringify({ event: "alert.nobody_to_tell", subject: alert.subject }));
      continue;
    }
    const sent = new Set(alert.sent);
    for (const [way, send] of ways) {
      if (sent.has(way)) continue;
      try {
        const res = await send(alert);
        if (!res.ok) throw new Error(`Answered ${res.status}`);
        sent.add(way);
      } catch (error) {
        const { message } = error as Error;
        console.error(JSON.stringify({ event: "alert.not_sent", way, message }));
      }
    }
    store.markSent(
      alert.id,
      [...sent],
      [...ways.keys()].every((way) => sent.has(way)),
    );
  }
}
