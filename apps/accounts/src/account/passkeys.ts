import type { Auth } from "../auth";
import type { Sql } from "../db";

/** Where a passkey is kept, from the identifier its maker gives every one of them. */
const PROVIDERS: Record<string, string> = {
  "fbfc3007-154e-4ecc-8c0b-6e020557d7bd": "Apple Passwords",
  "dd4ec289-e01d-41c9-bb89-70fa845d4bf2": "iCloud Keychain",
  "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4": "Google Password Manager",
  "adce0002-35bc-c60a-648b-0b25f1f05503": "Chrome on Mac",
  "08987058-cadc-4b81-b6e1-30de50dcbe96": "Windows Hello",
  "9ddd1817-af5a-4672-a2b9-3e3dd95000a9": "Windows Hello",
  "6028b017-b1d4-4c02-b4b3-afcdafc96bb2": "Windows Hello",
  "bada5566-a7aa-401f-bd96-45619a55120d": "1Password",
  "d548826e-79b4-db40-a3d8-11116f7e8349": "Bitwarden",
  "531126d6-e717-415c-9320-3d9aa6981239": "Dashlane",
  "53414d53-554e-4700-0000-000000000000": "Samsung Pass",
};

export interface PasskeyInfo {
  id: string;
  name: string;
  provider: string | null;
  /** Copied between the person's devices, so losing one phone is not losing the passkey. */
  synced: boolean;
  createdAt: string | null;
  lastUsedAt: string | null;
}

interface PasskeyRow {
  id: string;
  name?: string | null;
  aaguid?: string | null;
  backedUp?: boolean | null;
  createdAt?: Date | string | null;
}

const iso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

export async function listPasskeys(auth: Auth, sql: Sql, userId: string): Promise<PasskeyInfo[]> {
  const rows = await (
    await auth.$context
  ).adapter.findMany<PasskeyRow>({
    model: "passkey",
    where: [{ field: "userId", value: userId }],
  });
  if (!rows.length) return [];
  // Our own column, which the passkey plugin does not know about.
  const used = new Map(
    (await sql.query(`SELECT id, last_used_at FROM passkey WHERE user_id = $1`, [userId])).map(
      (row) => [String(row.id), row.last_used_at as string | null],
    ),
  );
  return rows.map((row) => {
    const provider = PROVIDERS[row.aaguid ?? ""] ?? null;
    return {
      id: row.id,
      name: row.name?.trim() || provider || "Passkey",
      provider,
      synced: Boolean(row.backedUp),
      createdAt: iso(row.createdAt),
      lastUsedAt: iso(used.get(row.id)),
    };
  });
}
