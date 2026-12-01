/**
 * Cloudflare Web Analytics (RUM) through the GraphQL Analytics API. Cookieless page-load counts
 * per hostname, from the zone-level automatic beacon on lifesmartfinance.com and lifesmart.live.
 * Needs CF_API_TOKEN (Account Analytics: Read) and CF_ACCOUNT_ID.
 */
const ENDPOINT = "https://api.cloudflare.com/client/v4/graphql";

export interface RumGroup {
  count: number;
  sum: { visits: number };
  dimensions: { date?: string; requestHost?: string; requestPath?: string };
}

export async function rumQuery(
  token: string,
  accountId: string,
  vars: {
    from: string;
    to: string;
    hosts: string[];
    dims: ("date" | "requestHost" | "requestPath")[];
    limit?: number;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<RumGroup[]> {
  const dims = vars.dims.join(" ");
  const order = vars.dims.includes("date") && vars.dims.length === 1 ? "date_ASC" : "count_DESC";
  const query = `query($a:String!,$s:Date!,$e:Date!,$h:[String!]){viewer{accounts(filter:{accountTag:$a}){rumPageloadEventsAdaptiveGroups(limit:${vars.limit ?? 1000},filter:{date_geq:$s,date_leq:$e,requestHost_in:$h,bot:0},orderBy:[${order}]){count sum{visits} dimensions{${dims}}}}}}`;
  const res = await fetchImpl(ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      query,
      variables: { a: accountId, s: vars.from, e: vars.to, h: vars.hosts },
    }),
  });
  if (!res.ok) throw new Error(`Cloudflare GraphQL failed (${res.status})`);
  const body = (await res.json()) as {
    data?: { viewer?: { accounts?: { rumPageloadEventsAdaptiveGroups?: RumGroup[] }[] } };
    errors?: { message: string }[] | null;
  };
  if (body.errors?.length) throw new Error(`Cloudflare GraphQL error: ${body.errors[0]!.message}`);
  return body.data?.viewer?.accounts?.[0]?.rumPageloadEventsAdaptiveGroups ?? [];
}
