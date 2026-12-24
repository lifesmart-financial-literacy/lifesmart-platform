import type { Result } from "./checks";
import { SERVICES } from "./checks";

type Row = Record<string, unknown>;

/** The part of a Durable Object's own SQLite that is used here. */
export interface Db {
  exec(query: string, ...params: (string | number | null)[]): { toArray(): Row[] };
}

export type State = "up" | "down" | "unknown";

export interface Incident {
  id: number;
  service: string;
  startedAt: number;
  endedAt: number | null;
}

export interface Notice {
  id: number;
  at: number;
  title: string;
  text: string;
}

export interface Status {
  state: State;
  checkedAt: number | null;
  notices: Notice[];
  services: {
    id: string;
    name: string;
    about: string;
    state: State;
    since: number | null;
    /** Share of checks that passed over the days there are. Null before the first check. */
    uptime: number | null;
    days: { day: string; checks: number; failures: number }[];
  }[];
  incidents: Incident[];
}

export interface Alert {
  id: number;
  at: number;
  subject: string;
  text: string;
  /** The ways it has already gone out, so a second try does not repeat them. */
  sent: string[];
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** One lost request is not an outage. Two in a row, a minute apart, are. */
export const FAILURES_TO_GO_DOWN = 2;
/** And it has to stay up for two before we say it is over. */
export const PASSES_TO_COME_BACK = 2;
/** With no check for this long the page says it does not know, and not that all is well. */
export const STALE_AFTER = 5 * MINUTE;
export const REMIND_EVERY = HOUR;
export const DAYS_SHOWN = 90;
const KEEP_INCIDENTS = 365 * DAY;
const GIVE_UP_ON_ALERT = DAY;

const nameOf = (id: string) => SERVICES.find((s) => s.id === id)?.name ?? id;
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

const TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
export const ukTime = (at: number) => TIME.format(at).replace(/,? at |, (?=\d\d:)/, " at ");

export function lasted(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours >= 48) return `${Math.round(hours / 24)} days`;
  return `${hours} hour${hours === 1 ? "" : "s"}${rest ? ` ${rest} min` : ""}`;
}

export class MonitorStore {
  constructor(
    private db: Db,
    private statusUrl: string,
  ) {
    for (const table of [
      `service (id TEXT PRIMARY KEY, down INTEGER NOT NULL DEFAULT 0, streak INTEGER NOT NULL
         DEFAULT 0, streak_from INTEGER, since INTEGER, error TEXT,
         checked_at INTEGER, told_blind INTEGER NOT NULL DEFAULT 0)`,
      `day (day TEXT, service TEXT, checks INTEGER NOT NULL, failures INTEGER NOT NULL,
         PRIMARY KEY (day, service))`,
      `incident (id INTEGER PRIMARY KEY AUTOINCREMENT, service TEXT NOT NULL,
         started_at INTEGER NOT NULL, ended_at INTEGER, error TEXT)`,
      `notice (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, title TEXT NOT NULL,
         text TEXT NOT NULL)`,
      `alert (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, subject TEXT NOT NULL,
         text TEXT NOT NULL, sent TEXT NOT NULL DEFAULT '')`,
      `fact (key TEXT PRIMARY KEY, value INTEGER NOT NULL)`,
    ]) {
      db.exec(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
  }

  private all(query: string, ...params: (string | number | null)[]) {
    return this.db.exec(query, ...params).toArray();
  }
  private fact(key: string): number | null {
    return (this.all(`SELECT value FROM fact WHERE key = ?`, key)[0]?.value as number) ?? null;
  }
  private setFact(key: string, value: number) {
    this.all(
      `INSERT INTO fact (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      key,
      value,
    );
  }
  private alert(at: number, subject: string, lines: string[]) {
    const text = [...lines, "", this.statusUrl].join("\n");
    this.all(`INSERT INTO alert (at, subject, text) VALUES (?, ?, ?)`, at, subject, text);
  }

  record(results: Result[], now: number) {
    const wentDown: string[] = [];
    const cameBack: string[] = [];
    const blind: string[] = [];
    for (const { id, ok, error, blocked } of results) {
      this.all(`INSERT INTO service (id, since) VALUES (?, ?) ON CONFLICT DO NOTHING`, id, now);
      const was = this.all(`SELECT * FROM service WHERE id = ?`, id)[0]!;
      if (blocked) {
        const last = (was.checked_at ?? was.since) as number;
        if (!was.told_blind && now - last >= STALE_AFTER) {
          blind.push(`${nameOf(id)}: ${error}`);
          this.all(`UPDATE service SET told_blind = 1 WHERE id = ?`, id);
        }
        continue;
      }
      this.all(`UPDATE service SET checked_at = ?, told_blind = 0 WHERE id = ?`, now, id);
      this.all(
        `INSERT INTO day (day, service, checks, failures) VALUES (?, ?, 1, ?)
         ON CONFLICT (day, service) DO UPDATE SET checks = checks + 1,
           failures = failures + excluded.failures`,
        dayOf(now),
        id,
        ok ? 0 : 1,
      );
      const down = Boolean(was.down);
      if (ok !== down) {
        // As it was. Whatever had started to change did not last.
        this.all(
          `UPDATE service SET streak = 0, streak_from = NULL, error = ? WHERE id = ?`,
          error ?? null,
          id,
        );
        continue;
      }
      const streak = (was.streak as number) + 1;
      const from = (was.streak_from as number | null) ?? now;
      if (streak < (down ? PASSES_TO_COME_BACK : FAILURES_TO_GO_DOWN)) {
        this.all(
          `UPDATE service SET streak = ?, streak_from = ?, error = ? WHERE id = ?`,
          streak,
          from,
          error ?? (was.error as string | null),
          id,
        );
        continue;
      }
      this.all(
        `UPDATE service SET down = ?, streak = 0, streak_from = NULL, since = ?, error = ?
         WHERE id = ?`,
        down ? 0 : 1,
        from,
        error ?? null,
        id,
      );
      if (down) {
        const [open] = this.all(
          `UPDATE incident SET ended_at = ? WHERE service = ? AND ended_at IS NULL RETURNING *`,
          from,
          id,
        );
        const time = open ? lasted(from - (open.started_at as number)) : "an unknown time";
        cameBack.push(`${nameOf(id)}: down for ${time}`);
      } else {
        this.all(
          `INSERT INTO incident (service, started_at, error) VALUES (?, ?, ?)`,
          id,
          from,
          error ?? null,
        );
        wentDown.push(`${nameOf(id)}: ${error ?? "failed"}`);
      }
    }
    const open = this.all(`SELECT * FROM service WHERE down = 1 ORDER BY since`);
    if (wentDown.length) {
      this.alert(now, `Down: ${wentDown.map((l) => l.split(":")[0]).join(", ")}`, [
        ...wentDown,
        "",
        "What to do: docs/infrastructure/environments-and-runbooks.md",
      ]);
    }
    if (blind.length) {
      this.alert(now, "Cannot check LifeSmart Accounts", [
        ...blind,
        "",
        "It may be working. What to do: apps/status/README.md, If the checks are blocked",
      ]);
    }
    if (cameBack.length) {
      const names = cameBack.map((l) => l.split(":")[0]).join(", ");
      const still = open.map((s) => `Still down: ${nameOf(s.id as string)}`);
      this.alert(now, `Working again: ${names}`, [...cameBack, ...still]);
    }
    if (wentDown.length || cameBack.length || !open.length) {
      this.setFact("reminded_at", now);
    } else if (now - (this.fact("reminded_at") ?? 0) >= REMIND_EVERY) {
      this.alert(
        now,
        `Still down: ${open.map((s) => nameOf(s.id as string)).join(", ")}`,
        open.map(
          (s) =>
            `${nameOf(s.id as string)}: down for ${lasted(now - (s.since as number))}. ${s.error ?? ""}`,
        ),
      );
      this.setFact("reminded_at", now);
    }
    this.all(`DELETE FROM day WHERE day < ?`, dayOf(now - DAYS_SHOWN * DAY));
    this.all(`DELETE FROM incident WHERE ended_at < ?`, now - KEEP_INCIDENTS);
  }

  /** Alerts that have not reached everybody yet, oldest first. */
  waiting(now: number): Alert[] {
    this.all(`DELETE FROM alert WHERE at < ?`, now - GIVE_UP_ON_ALERT);
    return this.all(`SELECT * FROM alert ORDER BY id LIMIT 10`).map((a) => ({
      id: a.id as number,
      at: a.at as number,
      subject: a.subject as string,
      text: a.text as string,
      sent: (a.sent as string).split(",").filter(Boolean),
    }));
  }
  markSent(id: number, sent: string[], finished: boolean) {
    if (finished) this.all(`DELETE FROM alert WHERE id = ?`, id);
    else this.all(`UPDATE alert SET sent = ? WHERE id = ?`, sent.join(","), id);
  }

  addNotice(title: string, text: string, now: number): number {
    return this.all(
      `INSERT INTO notice (at, title, text) VALUES (?, ?, ?) RETURNING id`,
      now,
      title,
      text,
    )[0]!.id as number;
  }
  removeNotice(id: number): boolean {
    return this.all(`DELETE FROM notice WHERE id = ? RETURNING id`, id).length > 0;
  }

  status(now: number): Status {
    const saved = new Map(this.all(`SELECT * FROM service`).map((s) => [s.id, s]));
    const counts = new Map(this.all(`SELECT * FROM day`).map((d) => [`${d.day} ${d.service}`, d]));
    const times = [...saved.values()].flatMap((s) => (s.checked_at as number | null) ?? []);
    const checkedAt = times.length ? Math.min(...times) : null;
    const services = SERVICES.map(({ id, name, about }) => {
      const row = saved.get(id);
      const fresh = now - ((row?.checked_at as number | null) ?? 0) < STALE_AFTER;
      const days = Array.from({ length: DAYS_SHOWN }, (_, i) => {
        const day = dayOf(now - (DAYS_SHOWN - 1 - i) * DAY);
        const found = counts.get(`${day} ${id}`);
        return {
          day,
          checks: (found?.checks as number) ?? 0,
          failures: (found?.failures as number) ?? 0,
        };
      });
      const checks = days.reduce((sum, d) => sum + d.checks, 0);
      const failures = days.reduce((sum, d) => sum + d.failures, 0);
      return {
        id,
        name,
        about,
        state: (!row || !fresh ? "unknown" : row.down ? "down" : "up") as State,
        since: (row?.since as number | null) ?? null,
        uptime: checks ? (checks - failures) / checks : null,
        days,
      };
    });
    return {
      state: services.some((s) => s.state === "down")
        ? "down"
        : services.some((s) => s.state === "unknown")
          ? "unknown"
          : "up",
      checkedAt,
      notices: this.all(`SELECT * FROM notice ORDER BY id DESC`) as unknown as Notice[],
      services,
      incidents: this.all(
        `SELECT * FROM incident WHERE ended_at IS NULL OR ended_at > ? ORDER BY started_at DESC LIMIT 30`,
        now - DAYS_SHOWN * DAY,
      ).map((i) => ({
        id: i.id as number,
        service: nameOf(i.service as string),
        startedAt: i.started_at as number,
        endedAt: i.ended_at as number | null,
      })),
    };
  }
}
