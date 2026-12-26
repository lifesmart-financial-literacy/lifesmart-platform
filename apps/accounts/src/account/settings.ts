import type { Sql } from "../db";

/** How the portal looks and reads for one person, on every device. */
export const DISPLAY_OPTIONS = {
  textSize: ["normal", "large", "larger"],
  contrast: ["normal", "more"],
  motion: ["system", "reduce"],
} as const;

const HEX = /^#[0-9a-f]{6}$/;

/** Null clears the accent; empty or missing means the default. */
export function parseAccent(value: unknown): string | null | undefined {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const colour = value.trim().toLowerCase();
  return HEX.test(colour) ? colour : undefined;
}

export interface UserSettings {
  textSize: string;
  contrast: string;
  motion: string;
  /** Empty until they choose one. */
  language: string | null;
  /** The colour they picked for buttons and highlights. Null uses the standard theme. */
  accent: string | null;
  setupFinished: boolean;
  /** Set while the account waits to be deleted. */
  deletesAt: string | null;
}

const DEFAULTS: UserSettings = {
  textSize: "normal",
  contrast: "normal",
  motion: "system",
  language: null,
  accent: null,
  setupFinished: false,
  deletesAt: null,
};

export async function getUserSettings(sql: Sql, userId: string): Promise<UserSettings> {
  const [row] = await sql.query(
    `SELECT s.*, d.delete_after FROM (SELECT $1::text AS id) x
     LEFT JOIN user_setting s ON s.user_id = x.id
     LEFT JOIN account_deletion d ON d.user_id = x.id`,
    [userId],
  );
  if (!row) return DEFAULTS;
  return {
    textSize: String(row.text_size ?? DEFAULTS.textSize),
    contrast: String(row.contrast ?? DEFAULTS.contrast),
    motion: String(row.motion ?? DEFAULTS.motion),
    language: (row.language as string | null) ?? null,
    accent: parseAccent(row.accent) ?? null,
    setupFinished: Boolean(row.setup_finished_at),
    deletesAt: row.delete_after ? new Date(row.delete_after as string).toISOString() : null,
  };
}

export async function saveUserSettings(
  sql: Sql,
  userId: string,
  patch: Partial<Pick<UserSettings, "textSize" | "contrast" | "motion" | "language" | "accent">>,
) {
  await sql.query(
    `INSERT INTO user_setting (user_id, text_size, contrast, motion, language, accent)
     VALUES ($1, COALESCE($2, 'normal'), COALESCE($3, 'normal'), COALESCE($4, 'system'), $5, $6)
     ON CONFLICT (user_id) DO UPDATE SET
       text_size = COALESCE($2, user_setting.text_size),
       contrast = COALESCE($3, user_setting.contrast),
       motion = COALESCE($4, user_setting.motion),
       language = COALESCE($5, user_setting.language),
       accent = CASE WHEN $7 THEN $6 ELSE user_setting.accent END,
       updated_at = now()`,
    [
      userId,
      patch.textSize ?? null,
      patch.contrast ?? null,
      patch.motion ?? null,
      patch.language ?? null,
      patch.accent ?? null,
      patch.accent !== undefined,
    ],
  );
}

const stamp = (column: "activity_seen_at" | "setup_finished_at") => (sql: Sql, userId: string) =>
  sql.query(
    `INSERT INTO user_setting (user_id, ${column}) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET ${column} = now(), updated_at = now()`,
    [userId],
  );
export const markActivitySeen = stamp("activity_seen_at");
export const markSetupFinished = stamp("setup_finished_at");
