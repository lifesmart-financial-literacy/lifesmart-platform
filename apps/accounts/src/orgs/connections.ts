import { discoverOIDCConfig, DiscoveryError, sso, type SSOOptions } from "@better-auth/sso";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { type AccessStore, emailDomain, normalizeEmail } from "../access";
import type { Sql } from "../db";
import type { Env } from "../env";
import { log } from "../observability";
import { isOrgRuleError, LIFESMART_ORG_ID, makeExternal, STAFF_SQL } from "./core";

/**
 * Signing in with an organisation's own provider. Better Auth's SSO plugin does the protocol work
 * (OpenID Connect and SAML). What we own is where connections live, who they may sign in and what
 * happens next. The rules for matching people to accounts are in docs/ORGANISATION-SIGN-IN.md.
 */
export type ConnectionKind = "oidc" | "saml";

export interface ConnectionConfig {
  // OpenID Connect
  clientId?: string;
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
  jwksEndpoint?: string;
  userInfoEndpoint?: string;
  tokenAuth?: "client_secret_post" | "client_secret_basic";
  // SAML
  metadata?: string;
  signed?: boolean;
  // Both: which claim or attribute holds what. Empty uses the usual names.
  emailClaim?: string | null;
  nameClaim?: string | null;
}

export interface Connection {
  id: string;
  organisationId: string;
  organisation: string;
  kind: ConnectionKind;
  enabled: boolean;
  testUntil: string | null;
  issuer: string;
  config: ConnectionConfig;
  lastOkAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  /** Proven domains: the only addresses this connection may speak for. */
  domains: string[];
}

const COLUMNS = `c.*, o.name AS organisation, ARRAY(SELECT d.domain FROM organisation_domain d
  WHERE d.organisation_id = c.organisation_id AND d.verified_at IS NOT NULL ORDER BY d.domain) AS domains`;
const FROM = `organisation_connection c JOIN organisation o ON o.id = c.organisation_id AND o.status = 'active'`;
const LIVE = `(c.enabled OR c.test_until > now())`;

const time = (value: unknown) => (value ? new Date(value as string).toISOString() : null);
const toConnection = (row: Record<string, unknown>): Connection => ({
  id: String(row.id),
  organisationId: String(row.organisation_id),
  organisation: String(row.organisation),
  kind: row.kind as ConnectionKind,
  enabled: Boolean(row.enabled),
  testUntil: time(row.test_until),
  issuer: String(row.issuer),
  config: (row.config ?? {}) as ConnectionConfig,
  lastOkAt: time(row.last_ok_at),
  lastError: (row.last_error as string | null) ?? null,
  lastErrorAt: time(row.last_error_at),
  domains: row.domains as string[],
});

export async function connectionOf(sql: Sql, organisationId: string): Promise<Connection | null> {
  const [row] = await sql.query(`SELECT ${COLUMNS} FROM ${FROM} WHERE c.organisation_id = $1`, [
    organisationId,
  ]);
  return row ? toConnection(row) : null;
}

/** The connection that speaks for an address, when its organisation has one switched on. */
export async function connectionForEmail(sql: Sql, email: string): Promise<Connection | null> {
  const [row] = await sql.query(
    `SELECT ${COLUMNS} FROM ${FROM} JOIN organisation_domain p
       ON p.organisation_id = c.organisation_id AND p.verified_at IS NOT NULL
     WHERE p.domain = $1 AND c.enabled`,
    [emailDomain(normalizeEmail(email))],
  );
  return row ? toConnection(row) : null;
}

/** Where to point the organisation's provider. These never change for a connection. */
export const addressesFor = (env: Pick<Env, "ACCOUNTS_URL">, id: string) => {
  const base = `${env.ACCOUNTS_URL.replace(/\/$/, "")}/api/auth/sso`;
  return {
    redirect: `${base}/callback/${id}`,
    acs: `${base}/saml2/sp/acs/${id}`,
    entityId: `${base}/saml2/sp/metadata?providerId=${id}`,
  };
};

// ---- Checking what an admin typed

const REFUSED: Record<string, string> = {
  discovery_not_found: "That address has no OpenID Connect details. Check it with your provider.",
  issuer_mismatch: "Your provider calls itself something else. Copy its issuer address exactly.",
  discovery_untrusted_origin: "One of your provider's addresses is not on the public internet.",
  discovery_timeout: "Your provider took too long to answer. Try again.",
};

const publicAddress = (text: string): URL | null => {
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  const host = url.hostname.toLowerCase();
  const named = host.includes(".") && !/^[\d.]+$/.test(host) && !host.startsWith("[");
  const inside = /(^|\.)(local|localhost|internal|lan|home|corp|test|arpa)$/.test(host);
  return url.protocol === "https:" && named && !inside && !url.username ? url : null;
};

/** Reads an OpenID Connect provider's own description of itself. */
export async function readProvider(
  input: string,
): Promise<{ issuer: string; config: ConnectionConfig } | { message: string }> {
  const issuer = input.trim().replace(/\/\.well-known\/openid-configuration$/, "");
  if (!publicAddress(issuer)) {
    return { message: "Enter an address that starts with https://, from your provider." };
  }
  const document = `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
  try {
    const found = await discoverOIDCConfig({
      issuer,
      discoveryEndpoint: document,
      // Every address it names gets the same check. Google's, for one, are on several hosts.
      isTrustedOrigin: (url) => publicAddress(url) !== null,
    });
    const auth = found.tokenEndpointAuthentication;
    if (auth === "private_key_jwt") {
      return { message: "Your provider must accept a client secret. Ask us if it cannot." };
    }
    return {
      issuer: found.issuer,
      config: {
        authorizationEndpoint: found.authorizationEndpoint,
        tokenEndpoint: found.tokenEndpoint,
        jwksEndpoint: found.jwksEndpoint,
        userInfoEndpoint: found.userInfoEndpoint,
        tokenAuth: auth,
      },
    };
  } catch (error) {
    const code = error instanceof DiscoveryError ? error.code : "";
    return {
      message: REFUSED[code] ?? "We could not read your provider's details. Check the address.",
    };
  }
}

const MAX_METADATA = 100_000;
/** Reads just enough of a SAML metadata file to refuse the wrong one early. The library checks it all. */
export function readMetadata(
  env: Pick<Env, "SAML_PRIVATE_KEY" | "SAML_CERTIFICATE">,
  xml: string,
): { issuer: string; config: ConnectionConfig } | { message: string } {
  const text = xml.trim();
  if (text.length > MAX_METADATA) return { message: "That file is too big to be right." };
  const issuer = /<(?:\w+:)?EntityDescriptor\b[^>]*\bentityID\s*=\s*["']([^"']+)["']/.exec(
    text,
  )?.[1];
  if (/<!(DOCTYPE|ENTITY)/i.test(text) || !issuer || !/<(?:\w+:)?IDPSSODescriptor\b/.test(text)) {
    return { message: "Paste the whole metadata file from your provider. It is XML." };
  }
  if (!/<(?:\w+:)?X509Certificate\b/.test(text)) {
    return { message: "That file has no signing certificate, so we could not trust its answers." };
  }
  const sso = /<(?:\w+:)?SingleSignOnService\b[^>]*HTTP-Redirect[^>]*>/.exec(text)?.[0];
  const target = /\bLocation\s*=\s*["']([^"']+)["']/.exec(sso ?? "")?.[1]?.replace(/&amp;/g, "&");
  if (!target || !publicAddress(target)) {
    return { message: "That file has no sign-in address we can send people to (HTTP-Redirect)." };
  }
  const signed = /\bWantAuthnRequestsSigned\s*=\s*["'](true|1)["']/.test(text);
  if (signed && !(env.SAML_PRIVATE_KEY && env.SAML_CERTIFICATE)) {
    return {
      message:
        "Your provider wants signed requests, which are not switched on here. Contact LifeSmart.",
    };
  }
  return { issuer, config: { metadata: text, signed } };
}

/** When the certificates in the metadata run out, soonest last so the newest decides. */
export async function certificateEnds(metadata: string | undefined): Promise<Date | null> {
  const { X509Certificate } = await import("node:crypto");
  const all = [...(metadata ?? "").matchAll(/<(?:\w+:)?X509Certificate[^>]*>([^<]+)</g)];
  const ends = all.flatMap(([, text]) => {
    try {
      const body = text!.replace(/\s+/g, "");
      const pem = `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;
      return [new Date(new X509Certificate(pem).validTo).getTime()];
    } catch {
      return [];
    }
  });
  return ends.length ? new Date(Math.max(...ends)) : null;
}

export const sealClientSecret = (env: Pick<Env, "BETTER_AUTH_SECRET">, secret: string) =>
  symmetricEncrypt({ key: env.BETTER_AUTH_SECRET, data: secret });

// ---- Handing connections to Better Auth

type Provider = NonNullable<SSOOptions["defaultSSO"]>[number];

const XMLSOAP = "http://schemas.xmlsoap.org/ws/2005/05/identity/claims";

/** Our side's metadata. Written here only to add the certificate that proves signed requests. */
const ourMetadata = (acs: string, entityId: string, certificate: string) => {
  const body = certificate.replace(/-----[^-]+-----|\s+/g, "");
  const escaped = entityId.replace(/&/g, "&amp;");
  return `<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" entityID="${escaped}"><md:SPSSODescriptor AuthnRequestsSigned="true" WantAssertionsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"><md:KeyDescriptor use="signing"><ds:KeyInfo><ds:X509Data><ds:X509Certificate>${body}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor><md:AssertionConsumerService index="0" isDefault="true" Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${acs}"/></md:SPSSODescriptor></md:EntityDescriptor>`;
};

async function toProvider(env: Env, c: Connection, sealed: string | null): Promise<Provider> {
  const base = { providerId: c.id, domain: c.domains.join(",") };
  const { config } = c;
  if (c.kind === "oidc") {
    return {
      ...base,
      oidcConfig: {
        issuer: c.issuer,
        pkce: true,
        clientId: config.clientId ?? "",
        clientSecret: sealed
          ? await symmetricDecrypt({ key: env.BETTER_AUTH_SECRET, data: sealed })
          : undefined,
        discoveryEndpoint: `${c.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`,
        authorizationEndpoint: config.authorizationEndpoint,
        tokenEndpoint: config.tokenEndpoint,
        jwksEndpoint: config.jwksEndpoint,
        userInfoEndpoint: config.userInfoEndpoint,
        tokenEndpointAuthentication: config.tokenAuth,
        // Nothing is done for people while they are away, so no refresh token is asked for.
        scopes: ["openid", "email", "profile"],
        mapping: {
          email: config.emailClaim || "email",
          name: config.nameClaim || "name",
        },
      },
    };
  }
  const { acs, entityId } = addressesFor(env, c.id);
  // Microsoft names its attributes by web address. Everyone else uses short names.
  const microsoft = config.metadata?.includes(XMLSOAP) || c.issuer.includes("sts.windows.net");
  const signed = Boolean(config.signed && env.SAML_PRIVATE_KEY && env.SAML_CERTIFICATE);
  return {
    ...base,
    samlConfig: {
      issuer: entityId,
      audience: entityId,
      entryPoint: "",
      idpMetadata: { metadata: config.metadata ?? "" },
      wantAssertionsSigned: true,
      authnRequestsSigned: signed,
      ...(signed
        ? {
            spMetadata: {
              privateKey: env.SAML_PRIVATE_KEY,
              metadata: ourMetadata(acs, entityId, env.SAML_CERTIFICATE!),
            },
          }
        : {}),
      mapping: {
        email: config.emailClaim || (microsoft ? `${XMLSOAP}/emailaddress` : "email"),
        name: config.nameClaim || "displayName",
        ...(microsoft
          ? { firstName: `${XMLSOAP}/givenname`, lastName: `${XMLSOAP}/surname` }
          : { firstName: "firstName", lastName: "lastName" }),
      },
    },
  };
}

/** Routes that let anyone with an account register a provider. Ours come from the portal. */
export const SSO_DISABLED_PATHS = [
  "/sso/register",
  "/sso/providers",
  "/sso/get-provider",
  "/sso/update-provider",
  "/sso/delete-provider",
  "/sso/request-domain-verification",
  "/sso/verify-domain",
];

const CONNECTION_PATH = /^\/sso\/(?:callback|saml2\/(?:sp\/(?:acs|slo)|logout))\/([\w-]+)/;
/** Which connection an SSO route is about, from its address. */
export const connectionIdIn = (path: string) => CONNECTION_PATH.exec(path)?.[1] ?? null;

export const isSsoPath = (path: string | undefined | null) => Boolean(path?.startsWith("/sso/"));

interface PluginDeps {
  env: Env;
  sql: Sql;
  access: AccessStore;
}

/** People the organisation's provider signs in belong to the organisation. */
async function join(
  { sql, access }: PluginDeps,
  connection: Connection,
  user: { id: string; email: string },
) {
  if (connection.organisationId !== LIFESMART_ORG_ID) await makeExternal(access.orgs, user.id);
  const [is] = await sql.query(
    `SELECT 1 FROM organisation_member WHERE organisation_id = $1 AND user_id = $2`,
    [connection.organisationId, user.id],
  );
  if (is) return;
  // Someone the directory has switched off stays out, whatever their provider still allows.
  const [off] = await sql.query(
    `SELECT 1 FROM directory_person WHERE organisation_id = $1 AND lower(email) = $2 AND NOT active`,
    [connection.organisationId, normalizeEmail(user.email)],
  );
  if (off) return;
  await access.orgs.addMember(connection.organisationId, user.id, "member", null);
  await access.audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "org.member.added",
    target: user.email,
    detail: { organisationId: connection.organisationId, userId: user.id, via: "sso" },
  });
}

/**
 * The SSO plugin, reading connections from our own table. The plugin looks in `defaultSSO` first,
 * so the one a request needs is put there just before it runs.
 */
export function organisationSignIn(deps: PluginDeps) {
  const { env, sql } = deps;
  const live: Provider[] = [];
  const connections = new Map<string, Connection>();

  async function load(id: string, anyState = false) {
    const [row] = await sql.query(
      `SELECT ${COLUMNS} FROM ${FROM} WHERE c.id = $1 AND ($2 OR ${LIVE})`,
      [id, anyState],
    );
    const at = live.findIndex((p) => p.providerId === id);
    if (!row) {
      if (at >= 0) live.splice(at, 1);
      connections.delete(id);
      throw new APIError("NOT_FOUND", {
        code: "SSO_NOT_FOUND",
        message: "This way of signing in is not available.",
      });
    }
    const connection = toConnection(row);
    const provider = await toProvider(env, connection, row.secret as string | null);
    live.splice(at >= 0 ? at : live.length, at >= 0 ? 1 : 0, provider);
    connections.set(id, connection);
    return connection;
  }

  const loader = {
    id: "lifesmart-connections",
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => ctx.path === "/sign-in/sso" || isSsoPath(ctx.path),
          handler: createAuthMiddleware(async (ctx) => {
            const params = ctx.params as { providerId?: string } | undefined;
            const id = String(
              params?.providerId ??
                (ctx.body as { providerId?: unknown } | undefined)?.providerId ??
                ctx.query?.providerId ??
                connectionIdIn(ctx.path ?? "") ??
                "",
            );
            // Our own metadata is needed to set the provider up, before anything is switched on.
            await load(id, ctx.path === "/sso/saml2/sp/metadata");
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;

  // Its own table is left out: our loader always answers first, so it is never read.
  const { schema: _table, ...plugin } = sso({
    defaultSSO: live,
    // Marks our connections as speaking for their domains, which is what allows linking.
    domainVerification: { enabled: true },
    provisionUserOnEveryLogin: true,
    provisionUser: async ({ user, provider }) => {
      const connection = connections.get(provider.providerId);
      if (!connection) return;
      await sql.query(`UPDATE organisation_connection SET last_ok_at = now() WHERE id = $1`, [
        connection.id,
      ]);
      await join(deps, connection, user).catch((error) => {
        // Out of seats, usually. They are signed in to their own account all the same.
        if (!isOrgRuleError(error)) throw error;
        log("warn", "sso.not_joined", { connection: connection.id, reason: error.code });
      });
    },
    saml: { enableInResponseToValidation: true, allowIdpInitiated: false, requireTimestamps: true },
  });

  return {
    plugins: [loader, plugin] as const,
    /** Why a provider may not sign this address in, or null. Runs for new and returning people. */
    async whyNot(
      providerId: string,
      email: string,
    ): Promise<{ code: string; message: string } | null> {
      const connection = connections.get(providerId) ?? (await load(providerId));
      const domain = emailDomain(normalizeEmail(email));
      if (!connection.domains.includes(domain)) {
        return {
          code: "SSO_WRONG_DOMAIN",
          message: `${connection.organisation} has not proven that ${domain || "that address"} is theirs.`,
        };
      }
      const [staff] = await sql.query(
        `SELECT 1 FROM "user" u WHERE lower(u.email) = $1 AND ${STAFF_SQL}
           AND $2 <> '${LIFESMART_ORG_ID}'`,
        [normalizeEmail(email), connection.organisationId],
      );
      if (!staff) return null;
      return { code: "SSO_STAFF", message: "LifeSmart staff sign in with LifeSmart." };
    },
  };
}

/** Keeps the reason a sign-in failed where the organisation's admins can see it. */
export async function noteSsoFailure(
  { sql, access }: { sql: Sql; access: AccessStore },
  id: string,
  reason: string,
  ip: string | null,
) {
  const [row] = await sql.query(
    `UPDATE organisation_connection SET last_error = $2, last_error_at = now() WHERE id = $1
     RETURNING organisation_id`,
    [id, reason.slice(0, 300)],
  );
  if (!row) return;
  await access.audit({
    actorId: null,
    actorEmail: null,
    action: "org.sso.failed",
    target: id,
    detail: { organisationId: String(row.organisation_id), reason: reason.slice(0, 300) },
    ip,
  });
}
