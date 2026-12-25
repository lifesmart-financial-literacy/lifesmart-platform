import { currentSecret, olderSecrets } from "../secrets";
import type { Sql } from "../db";
import type { Env } from "../env";
import type { JobContext } from "../jobs";
import { mailOwners, once } from "../admin/reminders";
import { reportError } from "../observability";

/**
 * The audit log is a chain: the database gives each row a number and a hash that covers the row
 * before it (migration 0026). This file checks the chain, signs where it has got to with a key
 * the database does not have, and copies rows out to wherever the environment says.
 */
const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function hmac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
}

/** Names the key without giving it away, so a rotated secret does not look like tampering. */
async function checkpointKey(from: string) {
  const secret = await hmac(from, "audit-checkpoint-v1");
  return { secret, id: (await hmac(secret, "id")).slice(0, 12) };
}

export interface ChainState {
  ok: boolean;
  rows: number;
  /** Where it first goes wrong. */
  brokenAt: number | null;
  problem: "missing" | "changed" | "rebuilt" | null;
  /** Checkpoints signed with a key that has since been replaced. */
  unreadable: number;
}

export async function checkChain(env: Env, sql: Sql): Promise<ChainState> {
  const keys = await Promise.all([currentSecret(env), ...olderSecrets(env)].map(checkpointKey));
  const [[count], [broken], checkpoints] = await Promise.all([
    sql.query(`SELECT count(*)::int AS n FROM audit_log`),
    sql.query(`SELECT * FROM audit_log_breaks()`),
    sql.query(
      `SELECT p.seq, p.hash, p.key_id, p.signature, a.hash AS now, c.floor_seq, c.head_seq
       FROM audit_checkpoint p CROSS JOIN audit_chain c LEFT JOIN audit_log a ON a.seq = p.seq
       ORDER BY p.seq`,
    ),
  ]);
  let unreadable = 0;
  let rebuiltAt: number | null = null;
  for (const p of checkpoints) {
    const key = keys.find((k) => k.id === p.key_id);
    if (!key) {
      unreadable += 1;
      continue;
    }
    const signed = (await hmac(key.secret, `${p.seq}:${p.hash}`)) === p.signature;
    const removed = Number(p.seq) <= Number(p.floor_seq);
    if (!signed || (!removed && p.now !== p.hash)) {
      rebuiltAt = Number(p.seq);
      break;
    }
  }
  const problem = broken
    ? (String(broken.problem) as "missing" | "changed")
    : rebuiltAt !== null
      ? ("rebuilt" as const)
      : null;
  return {
    ok: !problem,
    rows: Number(count?.n ?? 0),
    brokenAt: broken ? Number(broken.seq) : rebuiltAt,
    problem,
    unreadable,
  };
}

/** Daily: checks the whole log, tells owners if it does not hold, and signs it if it does. */
export async function checkAuditLog({ sql, env, access, fetch }: JobContext) {
  const state = await checkChain(env, sql);
  if (!state.ok) {
    if (await once(sql, `audit-broken:${state.problem}:${state.brokenAt}`)) {
      reportError(env, new Error("The audit log does not match its chain"), { ...state }, fetch);
      await mailOwners({ sql, env, access, fetch }, "audit_broken", "/admin/audit", {
        row: String(state.brokenAt),
      });
    }
    return { ...state };
  }
  const key = await checkpointKey(currentSecret(env));
  const [head] = await sql.query(
    `SELECT head_seq, head_hash FROM audit_chain WHERE head_seq > floor_seq`,
  );
  if (head) {
    await sql.query(
      `INSERT INTO audit_checkpoint (seq, hash, key_id, signature) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [
        head.head_seq,
        head.head_hash,
        key.id,
        await hmac(key.secret, `${head.head_seq}:${head.head_hash}`),
      ],
    );
  }
  return { ...state };
}

const BATCH = 500;
const MAX_BATCHES = 20;

type Copy = (lines: string, from: number, to: number) => Promise<void>;

/** The places this environment copies the log to. */
export function auditCopies(env: Env, fetchImpl: typeof fetch): Record<string, Copy> {
  const out: Record<string, Copy> = {};
  if (env.AUDIT_STREAM_URL) {
    out.stream = async (lines) => {
      const at = Math.floor(Date.now() / 1000);
      const res = await fetchImpl(env.AUDIT_STREAM_URL!, {
        method: "POST",
        headers: {
          "content-type": "application/x-ndjson",
          ...(env.AUDIT_STREAM_SECRET
            ? {
                "x-lifesmart-signature": `t=${at},v1=${await hmac(env.AUDIT_STREAM_SECRET, `${at}.${lines}`)}`,
              }
            : {}),
        },
        body: lines,
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`The audit stream answered ${res.status}`);
    };
  }
  if (env.AUDIT_ARCHIVE) {
    out.archive = async (lines, from, to) => {
      const name = `audit/${String(from).padStart(12, "0")}-${String(to).padStart(12, "0")}.ndjson`;
      // Never replaces a file that is already there.
      await env.AUDIT_ARCHIVE!.put(name, lines, {
        onlyIf: new Headers({ "if-none-match": "*" }),
        httpMetadata: { contentType: "application/x-ndjson" },
      });
    };
  }
  return out;
}

/** Hourly: sends new rows on, in order. A failure stops there and carries on next time. */
export async function copyAuditLog({ sql, env, fetch }: JobContext) {
  const copied: Record<string, number> = {};
  let failed: unknown = null;
  for (const [name, copy] of Object.entries(auditCopies(env, fetch))) {
    copied[name] = 0;
    try {
      for (let i = 0; i < MAX_BATCHES; i++) {
        const rows = await sql.query(
          `SELECT seq, hash, id, created_at, actor_id, actor_email, action, target, detail, ip, request_id
           FROM audit_log WHERE seq > coalesce((SELECT seq FROM audit_copy WHERE name = $1), 0)
           ORDER BY seq LIMIT ${BATCH}`,
          [name],
        );
        if (!rows.length) break;
        const last = Number(rows.at(-1)!.seq);
        await copy(
          rows.map((r) => `${JSON.stringify({ ...r, seq: Number(r.seq) })}\n`).join(""),
          Number(rows[0]!.seq),
          last,
        );
        await sql.query(
          `INSERT INTO audit_copy (name, seq, last_ok_at) VALUES ($1, $2, now())
           ON CONFLICT (name) DO UPDATE SET seq = $2, last_ok_at = now(), last_error = NULL`,
          [name, last],
        );
        copied[name] += rows.length;
        if (rows.length < BATCH) break;
      }
    } catch (error) {
      failed = error;
      await sql.query(
        `INSERT INTO audit_copy (name, last_error) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET last_error = $2`,
        [name, String((error as Error).message).slice(0, 300)],
      );
    }
  }
  if (failed) throw failed;
  return copied;
}

/** Rows up to here have reached every copy, so retention may remove them. Null: no copies. */
export async function copiedTo(sql: Sql, env: Env): Promise<number | null> {
  const names = Object.keys(auditCopies(env, fetch));
  if (!names.length) return null;
  const rows = await sql.query(`SELECT name, seq FROM audit_copy WHERE name = ANY($1::text[])`, [
    names,
  ]);
  return Math.min(...names.map((n) => Number(rows.find((r) => r.name === n)?.seq ?? 0)));
}

export interface AuditSafety {
  chain: ChainState;
  checkedAt: string | null;
  copies: { name: string; behind: number; lastOkAt: string | null; lastError: string | null }[];
}

export async function auditSafety(env: Env, sql: Sql): Promise<AuditSafety> {
  const names = Object.keys(auditCopies(env, fetch));
  const [chain, [last], rows, [head]] = await Promise.all([
    checkChain(env, sql),
    sql.query(`SELECT max(created_at) AS at FROM audit_checkpoint`),
    sql.query(`SELECT * FROM audit_copy`),
    sql.query(`SELECT head_seq FROM audit_chain`),
  ]);
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return {
    chain,
    checkedAt: iso(last?.at),
    copies: names.map((name) => {
      const row = rows.find((r) => r.name === name);
      return {
        name,
        behind: Number(head?.head_seq ?? 0) - Number(row?.seq ?? 0),
        lastOkAt: iso(row?.last_ok_at),
        lastError: (row?.last_error as string | null) ?? null,
      };
    }),
  };
}
