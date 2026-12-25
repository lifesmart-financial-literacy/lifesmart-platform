import type { Auth } from "./auth";

type AdapterRow = {
  id: string;
  clientId?: string | null;
  userId?: string | null;
  name?: string | null;
  revoked?: Date | string | null;
  scopes?: string[] | null;
  createdAt?: Date | string | null;
};

type AuthAdapter = {
  findMany: (opts: {
    model: string;
    where?: { field: string; value: string }[];
  }) => Promise<AdapterRow[]>;
  update: (opts: {
    model: string;
    where: { field: string; value: string }[];
    update: Record<string, unknown>;
  }) => Promise<unknown>;
  delete: (opts: { model: string; where: { field: string; value: string }[] }) => Promise<unknown>;
};

export interface ConnectedApp {
  clientId: string;
  name: string;
  scopes: string[];
  grantedAt: string | null;
  /** When the app last got a new token for this person. */
  lastUsedAt: string | null;
}

async function adapterOf(auth: Auth): Promise<AuthAdapter> {
  const ctx = await auth.$context;
  return ctx.adapter as AuthAdapter;
}

export async function listConnectedApps(auth: Auth, userId: string): Promise<ConnectedApp[]> {
  const adapter = await adapterOf(auth);
  const consents = await adapter
    .findMany({ model: "oauthConsent", where: [{ field: "userId", value: userId }] })
    .catch(() => [] as AdapterRow[]);
  const tokens = await adapter
    .findMany({ model: "oauthAccessToken", where: [{ field: "userId", value: userId }] })
    .catch(() => [] as AdapterRow[]);
  const refreshTokens = await adapter
    .findMany({ model: "oauthRefreshToken", where: [{ field: "userId", value: userId }] })
    .catch(() => [] as AdapterRow[]);
  const byClient = new Map<string, ConnectedApp>();

  const remember = (row: AdapterRow, grantedAt: Date | string | null | undefined) => {
    const clientId = (row.clientId || "").trim();
    if (!clientId) return;
    const existing = byClient.get(clientId);
    const iso = grantedAt ? new Date(grantedAt).toISOString() : null;
    if (!existing) {
      byClient.set(clientId, {
        clientId,
        name: clientId,
        scopes: Array.isArray(row.scopes) ? row.scopes : [],
        grantedAt: iso,
        lastUsedAt: null,
      });
      return;
    }
    if (iso && (!existing.grantedAt || iso < existing.grantedAt)) existing.grantedAt = iso;
    if (Array.isArray(row.scopes) && row.scopes.length > existing.scopes.length) {
      existing.scopes = row.scopes;
    }
  };

  for (const row of consents) remember(row, row.createdAt);
  for (const row of [...tokens, ...refreshTokens]) {
    if (row.revoked) continue;
    remember(row, row.createdAt);
    const app = byClient.get((row.clientId || "").trim());
    const at = row.createdAt ? new Date(row.createdAt).toISOString() : null;
    if (app && at && (!app.lastUsedAt || at > app.lastUsedAt)) app.lastUsedAt = at;
  }

  const clients = await adapter.findMany({ model: "oauthClient" }).catch(() => [] as AdapterRow[]);
  const names = new Map<string, string>();
  for (const client of clients) {
    if (client.clientId) names.set(client.clientId, (client.name || client.clientId).trim());
  }
  return [...byClient.values()]
    .map((app) => ({ ...app, name: names.get(app.clientId) || app.name }))
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
}

export async function revokeConnectedApp(
  auth: Auth,
  userId: string,
  clientId: string,
): Promise<{ consents: number; access: number; refresh: number } | null> {
  const id = clientId.trim();
  if (!id) return null;
  const adapter = await adapterOf(auth);
  const now = new Date();
  const consents = await adapter
    .findMany({ model: "oauthConsent", where: [{ field: "userId", value: userId }] })
    .catch(() => [] as AdapterRow[]);
  let consentCount = 0;
  for (const row of consents) {
    if (row.clientId !== id) continue;
    await adapter.delete({ model: "oauthConsent", where: [{ field: "id", value: row.id }] });
    consentCount += 1;
  }

  let access = 0;
  let refresh = 0;
  const accessRows = await adapter
    .findMany({ model: "oauthAccessToken", where: [{ field: "userId", value: userId }] })
    .catch(() => [] as AdapterRow[]);
  for (const row of accessRows) {
    if (row.clientId !== id || row.revoked) continue;
    await adapter.update({
      model: "oauthAccessToken",
      where: [{ field: "id", value: row.id }],
      update: { revoked: now },
    });
    access += 1;
  }
  const refreshRows = await adapter
    .findMany({ model: "oauthRefreshToken", where: [{ field: "userId", value: userId }] })
    .catch(() => [] as AdapterRow[]);
  for (const row of refreshRows) {
    if (row.clientId !== id || row.revoked) continue;
    await adapter.update({
      model: "oauthRefreshToken",
      where: [{ field: "id", value: row.id }],
      update: { revoked: now },
    });
    refresh += 1;
  }
  if (!consentCount && !access && !refresh) return null;
  return { consents: consentCount, access, refresh };
}
