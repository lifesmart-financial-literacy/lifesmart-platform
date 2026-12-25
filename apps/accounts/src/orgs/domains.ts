import type { JobContext } from "../jobs";
import { emailEnabled, sendAndLogMail } from "../email";
import { wordedMail } from "../email-wording";
import { errorFields, log } from "../observability";
import { orgContacts } from "./people";

export const txtValue = (token: string) => `lifesmart-verify=${token}`;

const RESOLVER = "https://cloudflare-dns.com/dns-query";
/** Days in a row a proven domain's record may be missing before it stops counting. */
const MISSES = 7;

/**
 * Whether the domain publishes our record. Null when DNS could not be asked, which is never held
 * against anyone.
 */
export async function hasRecord(
  domain: string,
  token: string,
  fetchImpl: typeof fetch,
): Promise<boolean | null> {
  try {
    const url = new URL(RESOLVER);
    url.searchParams.set("name", domain);
    url.searchParams.set("type", "TXT");
    const res = await fetchImpl(url.toString(), {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { Status?: number; Answer?: { data?: string }[] };
    // 0 is an answer and 3 is "no such name". Anything else is the resolver's own trouble.
    if (data.Status !== 0 && data.Status !== 3) return null;
    return (data.Answer ?? []).some(
      // Long records arrive as several quoted pieces.
      (a) => (a.data ?? "").replace(/"\s*"/g, "").replace(/^"|"$/g, "").trim() === txtValue(token),
    );
  } catch (error) {
    log("warn", "domain.lookup_failed", errorFields(error));
    return null;
  }
}

/** Finishes domains whose record has appeared, and drops ones whose record has gone. */
export async function recheckDomains({ sql, env, access, fetch }: JobContext) {
  const rows = await sql.query(
    `SELECT d.domain, d.organisation_id, d.token, d.verified_at, d.missed, o.name, o.slug
     FROM organisation_domain d JOIN organisation o ON o.id = d.organisation_id
     WHERE o.status = 'active' AND (d.verified_by = 'dns'
       OR (d.verified_at IS NULL AND d.created_at > now() - interval '30 days'))
     ORDER BY d.checked_at NULLS FIRST LIMIT 40`,
  );
  let verified = 0;
  let lost = 0;
  for (const row of rows) {
    const domain = String(row.domain);
    const organisationId = String(row.organisation_id);
    const found = await hasRecord(domain, String(row.token), fetch);
    if (found === null) continue;
    const record = (action: string) =>
      access.audit({
        actorId: null,
        actorEmail: null,
        action,
        target: domain,
        detail: { organisationId, method: "dns" },
      });
    if (found) {
      try {
        await access.orgs.verifyDomain(organisationId, domain, "dns");
      } catch {
        continue; // Someone else proved it first.
      }
      if (!row.verified_at) {
        verified += 1;
        await record("org.domain.verified");
      }
      continue;
    }
    const missed = Number(row.missed) + 1;
    const gone = Boolean(row.verified_at) && missed >= MISSES;
    await sql.query(
      `UPDATE organisation_domain SET checked_at = now(), missed = $3,
         verified_at = CASE WHEN $4 THEN NULL ELSE verified_at END,
         verified_by = CASE WHEN $4 THEN NULL ELSE verified_by END
       WHERE domain = $1 AND organisation_id = $2`,
      [domain, organisationId, row.verified_at ? missed : 0, gone],
    );
    if (!gone) continue;
    lost += 1;
    await record("org.domain.lost");
    if (!emailEnabled(env)) continue;
    for (const to of await orgContacts(sql, organisationId, ["owner", "admin"])) {
      await sendAndLogMail(
        env,
        wordedMail("domain_lost", {
          to,
          url: new URL(`/org/${String(row.slug)}/domains`, env.ACCOUNTS_URL).toString(),
          organisationId,
          vars: { domain, organisation: String(row.name) },
        }),
        fetch,
        access,
        { organisationId, via: "domain_lost" },
      );
    }
  }
  return { checked: rows.length, verified, lost };
}
