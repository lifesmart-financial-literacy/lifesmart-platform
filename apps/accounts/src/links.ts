import { neon } from "@neondatabase/serverless";
import type { Env } from "./env";

/** Storage for user -> Firebase uid links (table firebase_link). */
export interface LinkStore {
  get(userId: string, projectId: string): Promise<string | null>;
  /** Inserts the link unless one already exists. Returns the uid that is stored. */
  put(userId: string, projectId: string, firebaseUid: string): Promise<string>;
}

export function neonLinkStore(env: Env): LinkStore {
  const sql = neon(env.DATABASE_URL);
  return {
    async get(userId, projectId) {
      const rows = (await sql.query(
        `SELECT firebase_uid FROM firebase_link WHERE user_id = $1 AND project_id = $2`,
        [userId, projectId],
      )) as { firebase_uid: string }[];
      return rows[0]?.firebase_uid ?? null;
    },
    async put(userId, projectId, firebaseUid) {
      await sql.query(
        `INSERT INTO firebase_link (user_id, project_id, firebase_uid) VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING`,
        [userId, projectId, firebaseUid],
      );
      const stored = await this.get(userId, projectId);
      if (!stored) throw new Error("firebase uid is already linked to another account");
      return stored;
    },
  };
}

export function memoryLinkStore(): LinkStore & { rows: Map<string, string> } {
  const rows = new Map<string, string>();
  return {
    rows,
    async get(userId, projectId) {
      return rows.get(`${userId}|${projectId}`) ?? null;
    },
    async put(userId, projectId, firebaseUid) {
      const key = `${userId}|${projectId}`;
      const taken = [...rows.entries()].some(
        ([k, v]) => k !== key && k.endsWith(`|${projectId}`) && v === firebaseUid,
      );
      if (taken) throw new Error("firebase uid is already linked to another account");
      if (!rows.has(key)) rows.set(key, firebaseUid);
      return rows.get(key)!;
    },
  };
}
