/**
 * Server-side GA4 Data API client. Authenticates as a Google service account (JSON key in the
 * GA_SERVICE_ACCOUNT_JSON secret) with the read-only analytics scope. The key never leaves the
 * Worker and nothing about it is logged.
 */
import { SignJWT, importPKCS8 } from "jose";

const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const DATA_API = "https://analyticsdata.googleapis.com/v1beta";

export interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export function parseServiceAccount(json: string | undefined): ServiceAccount | null {
  if (!json?.trim()) return null;
  try {
    const sa = JSON.parse(json) as Partial<ServiceAccount>;
    if (typeof sa.client_email !== "string" || typeof sa.private_key !== "string") return null;
    if (!sa.private_key.includes("PRIVATE KEY")) return null;
    return { client_email: sa.client_email, private_key: sa.private_key, token_uri: sa.token_uri };
  } catch {
    return null;
  }
}

let tokenCache: { email: string; token: string; expires: number } | null = null;

export async function accessToken(
  sa: ServiceAccount,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.email === sa.client_email && tokenCache.expires - 60 > now)
    return tokenCache.token;
  const tokenUri = sa.token_uri || "https://oauth2.googleapis.com/token";
  const key = await importPKCS8(sa.private_key, "RS256");
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setAudience(tokenUri)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const res = await fetchImpl(tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status})`);
  const body = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("Google token exchange returned no token");
  tokenCache = {
    email: sa.client_email,
    token: body.access_token,
    expires: now + (body.expires_in ?? 3600),
  };
  return body.access_token;
}

// --- Minimal Data API request/response types ------------------------------------------------

export interface FilterExpression {
  filter?: {
    fieldName: string;
    stringFilter?: { value: string; matchType?: "EXACT" | "FULL_REGEXP" };
    inListFilter?: { values: string[] };
  };
  andGroup?: { expressions: FilterExpression[] };
}

export interface RunReportRequest {
  dateRanges: { startDate: string; endDate: string; name?: string }[];
  dimensions?: { name: string }[];
  metrics: { name: string }[];
  dimensionFilter?: FilterExpression;
  orderBys?: (
    | { metric: { metricName: string }; desc?: boolean }
    | { dimension: { dimensionName: string }; desc?: boolean }
  )[];
  limit?: number;
  keepEmptyRows?: boolean;
}

export interface ReportRow {
  dimensionValues?: { value: string }[];
  metricValues?: { value: string }[];
}

export interface RunReportResponse {
  dimensionHeaders?: { name: string }[];
  metricHeaders?: { name: string }[];
  rows?: ReportRow[];
}

/** Rows as plain objects keyed by header name; metrics become numbers. */
export function rowsOf(report: RunReportResponse): Record<string, string | number>[] {
  const dims = (report.dimensionHeaders ?? []).map((h) => h.name);
  const mets = (report.metricHeaders ?? []).map((h) => h.name);
  return (report.rows ?? []).map((row) => {
    const out: Record<string, string | number> = {};
    dims.forEach((d, i) => (out[d] = row.dimensionValues?.[i]?.value ?? ""));
    mets.forEach((m, i) => (out[m] = Number(row.metricValues?.[i]?.value ?? 0) || 0));
    return out;
  });
}

/** Only production traffic for these streams and hosts. */
export function streamHostFilter(streamIds: string[], hosts: string[]): FilterExpression {
  return {
    andGroup: {
      expressions: [
        streamIds.length === 1
          ? {
              filter: {
                fieldName: "streamId",
                stringFilter: { value: streamIds[0]!, matchType: "EXACT" },
              },
            }
          : { filter: { fieldName: "streamId", inListFilter: { values: streamIds } } },
        { filter: { fieldName: "hostName", inListFilter: { values: hosts } } },
      ],
    },
  };
}

export async function batchRunReports(
  sa: ServiceAccount,
  propertyId: string,
  requests: RunReportRequest[],
  fetchImpl: typeof fetch = fetch,
): Promise<RunReportResponse[]> {
  if (!/^\d+$/.test(propertyId)) throw new Error("GA4 property id must be numeric");
  const token = await accessToken(sa, fetchImpl);
  const res = await fetchImpl(`${DATA_API}/properties/${propertyId}:batchRunReports`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ requests }),
  });
  if (!res.ok) {
    // Status only: Google's error body can echo request details.
    throw new Error(`GA4 batchRunReports failed for property ${propertyId} (${res.status})`);
  }
  const body = (await res.json()) as { reports?: RunReportResponse[] };
  return body.reports ?? [];
}

export function resetTokenCache(): void {
  tokenCache = null;
}
