import type { Sql } from "../db";

/** How the portal looks and reads for one person, on every device. */
export const DISPLAY_OPTIONS = {
  textSize: ["normal", "large", "larger"],
  contrast: ["normal", "more"],
  motion: ["system", "reduce"],
} as const;

export interface UserSettings {
  textSize: string;
  contrast: string;
  motion: string;
  /** Empty until they choose one. */
  language: string | null;
  setupFinished: boolean;
}

const DEFAULTS: UserSettings = {
  textSize: "normal",
  contrast: "normal",
  motion: "system",
  language: null,
  setupFinished: false,
};

export async function getUserSettings(sql: Sql, userId: string): Promise<UserSettings> {
  const [row] = await sql.query(`SELECT * FROM user_setting WHERE user_id = $1`, [userId]);
  if (!row) return DEFAULTS;
  return {
    textSize: String(row.text_size),
    contrast: String(row.contrast),
    motion: String(row.motion),
    language: (row.language as string | null) ?? null,
    setupFinished: Boolean(row.setup_finished_at),
  };
}

export async function saveUserSettings(
  sql: Sql,
  userId: string,
  patch: Partial<Pick<UserSettings, "textSize" | "contrast" | "motion" | "language">>,
) {
  await sql.query(
    `INSERT INTO user_setting (user_id, text_size, contrast, motion, language)
     VALUES ($1, COALESCE($2, 'normal'), COALESCE($3, 'normal'), COALESCE($4, 'system'), $5)
     ON CONFLICT (user_id) DO UPDATE SET
       text_size = COALESCE($2, user_setting.text_size),
       contrast = COALESCE($3, user_setting.contrast),
       motion = COALESCE($4, user_setting.motion),
       language = COALESCE($5, user_setting.language),
       updated_at = now()`,
    [
      userId,
      patch.textSize ?? null,
      patch.contrast ?? null,
      patch.motion ?? null,
      patch.language ?? null,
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
