import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SignedXml } from "xml-crypto";
import { ACCOUNTS, json } from "./helpers";
import { usePgApp } from "./pg";

/** Signing in with an organisation's own provider, against a stand-in for that provider. */
const t = usePgApp({ SIGNUP_MODE: "invite" });
const ISSUER = "https://id.oakfield.example";
type Person = Awaited<ReturnType<typeof t.person>>;

const cookies = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0]!)
    .join("; ");

async function school() {
  const org = await t.access().orgs.create({
    name: "Oakfield Academy",
    kind: "school",
    country: "GB",
    entitlements: [{ toolId: "live", seats: null }],
  });
  const owner = await account("priya@oakfield.example");
  await t.access().orgs.addMember(org.id, owner.id, "owner", null);
  await t.sql.query(
    `INSERT INTO organisation_domain (organisation_id, domain, verified_at)
     VALUES ($1, 'oakfield.example', now())`,
    [org.id],
  );
  const api = (path: string) => `/api/orgs/${org.id}/${path}`;
  return { org, owner, api };
}
/** Someone with a confirmed address. Sign-up is by invitation, except while making them. */
async function account(email: string): Promise<Person> {
  t.env.SIGNUP_MODE = "open";
  const person = await t.person(email).finally(() => (t.env.SIGNUP_MODE = "invite"));
  await t.sql.query(`UPDATE "user" SET email_verified = true WHERE id = $1`, [person.id]);
  return person;
}
const ok = async <T = Record<string, unknown>>(res: Response) => {
  const text = await res.text();
  expect(res.status, text).toBe(200);
  return JSON.parse(text) as T;
};
const where = (res: Response) => {
  expect(res.status).toBe(302);
  return new URL(res.headers.get("location")!, ACCOUNTS);
};
const members = async (orgId: string) =>
  (
    await t.sql.query(
      `SELECT u.email, m.role FROM organisation_member m JOIN "user" u ON u.id = m.user_id
       WHERE m.organisation_id = $1 ORDER BY u.email`,
      [orgId],
    )
  ).map((r) => `${String(r.email)} ${String(r.role)}`);
const start = (body: object) => t.request("/api/sso/start", json(body));

// ---- A stand-in OpenID Connect provider

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
/** What the provider will say about whoever signs in next. */
let claims: Record<string, unknown> = {};
let nonce: string | null = null;
beforeAll(async () => {
  keys = await generateKeyPair("RS256");
});
beforeEach(() => {
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith(ISSUER)) return real(input, init);
    if (url.endsWith("/.well-known/openid-configuration")) {
      return Response.json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/authorize`,
        token_endpoint: `${ISSUER}/token`,
        jwks_uri: `${ISSUER}/keys`,
        token_endpoint_auth_methods_supported: ["client_secret_post"],
      });
    }
    if (url.endsWith("/keys")) {
      return Response.json({
        keys: [{ ...(await exportJWK(keys.publicKey)), kid: "k", alg: "RS256" }],
      });
    }
    if (url.endsWith("/token")) {
      const id_token = await new SignJWT({ ...claims, ...(nonce ? { nonce } : {}) })
        .setProtectedHeader({ alg: "RS256", kid: "k" })
        .setIssuer(ISSUER)
        .setAudience("client-1")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(keys.privateKey);
      return Response.json({ access_token: "a", token_type: "Bearer", id_token });
    }
    return new Response("", { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const connect = (s: { owner: Person; api: (p: string) => string }, more = {}) =>
  s.owner.post(s.api("connection"), {
    kind: "oidc",
    issuer: ISSUER,
    clientId: "client-1",
    clientSecret: "hush",
    ...more,
  });

/** Follows a sign-in from our "go there" answer to where the person lands. */
async function comeBack(res: Response, url: string, who: Record<string, unknown>) {
  const to = new URL(url);
  claims = who;
  nonce = to.searchParams.get("nonce");
  const back = new URL(to.searchParams.get("redirect_uri")!);
  back.searchParams.set("code", "c");
  back.searchParams.set("state", to.searchParams.get("state")!);
  return t.request(back.pathname + back.search, { headers: { cookie: cookies(res) } });
}
async function signIn(who: Record<string, unknown>, email = String(who.email)) {
  const res = await start({ email });
  const { url } = await ok<{ url: string }>(res.clone());
  return comeBack(res, url, who);
}
const PRIYA = { sub: "1", email: "priya@oakfield.example", name: "Priya Shah" };
const AMIR = { sub: "2", email: "amir@oakfield.example", name: "Amir Khan" };

/** Set up, tried by the owner, and switched on. */
async function working(use: "offer" | "require" = "offer") {
  const s = await school();
  await ok(await connect(s));
  const tried = await s.owner.post(s.api("connection/try"));
  const { next } = await ok<{ next: string }>(tried.clone());
  expect(where(await comeBack(tried, next, PRIYA)).search).toBe("?tried=1");
  await ok(await s.owner.post(s.api("connection/use"), { use }));
  return s;
}

describe("OpenID Connect", () => {
  it("has to be tried before anyone is sent there", async () => {
    const s = await school();
    expect(await (await s.owner.get(`/org/${s.org.slug}/sign-on`)).text()).toContain(
      "Connect with OpenID Connect",
    );
    await ok(await connect(s));
    expect((await s.owner.post(s.api("connection/use"), { use: "require" })).status).toBe(400);
    expect((await start({ email: AMIR.email })).status).toBe(404);

    const tried = await s.owner.post(s.api("connection/try"));
    const { next } = await ok<{ next: string }>(tried.clone());
    expect(next).toContain(`${ISSUER}/authorize`);
    expect(where(await comeBack(tried, next, PRIYA)).pathname).toBe(`/org/${s.org.slug}/sign-on`);
    await ok(await s.owner.post(s.api("connection/use"), { use: "offer" }));

    const page = await (await s.owner.get(`/org/${s.org.slug}/sign-on`)).text();
    expect(page).toContain("Give these to your provider");
    expect(page).not.toContain("hush");
    const [row] = await t.sql.query(`SELECT secret FROM organisation_connection`);
    expect(row!.secret).not.toContain("hush");
  });

  it("makes an account for someone new and puts them in the organisation", async () => {
    const s = await working();
    const back = await signIn(AMIR);
    expect(where(back).pathname).not.toBe("/error");
    expect(await members(s.org.id)).toEqual([
      "amir@oakfield.example member",
      "priya@oakfield.example owner",
    ]);
    const session = await t.request("/api/session", { headers: { cookie: cookies(back) } });
    expect(await session.json()).toMatchObject({
      authenticated: true,
      principal: "external",
      auth: { amr: ["fed"] },
    });
    const [amir] = await t.sql.query(`SELECT email_verified FROM "user" WHERE email = $1`, [
      AMIR.email,
    ]);
    expect(amir!.email_verified).toBe(true);
  });

  it("links to the account someone already has", async () => {
    await working();
    const amir = await account(AMIR.email);
    expect(where(await signIn(AMIR)).pathname).not.toBe("/error");
    const [{ n }] = (await t.sql.query(
      `SELECT count(*)::int AS n FROM "session" WHERE user_id = $1`,
      [amir.id],
    )) as [{ n: number }];
    expect(n).toBe(2);
  });

  it("does not take over an account whose address was never confirmed", async () => {
    await working();
    const amir = await account(AMIR.email);
    await t.sql.query(`UPDATE "user" SET email_verified = false WHERE id = $1`, [amir.id]);
    const to = where(await signIn(AMIR));
    expect(to.pathname).toBe("/error");
    expect(to.searchParams.get("error")).toBe("account not linked");
    expect(await (await t.request(to.pathname + to.search)).text()).not.toContain(
      "Something went wrong",
    );
  });

  it("only speaks for the organisation's own domains, and says so in the history", async () => {
    const s = await working();
    const to = where(await signIn({ sub: "9", email: "boss@elsewhere.example" }, AMIR.email));
    expect(to.pathname).toBe("/error");
    expect(to.searchParams.get("error")).toBe("SSO_WRONG_DOMAIN");
    await vi.waitFor(async () => {
      const page = await (await s.owner.get(`/org/${s.org.slug}/sign-on`)).text();
      expect(page).toContain("has not proven that elsewhere.example");
    });
    expect(await (await s.owner.get(`/org/${s.org.slug}/history`)).text()).toContain(
      "Single sign-on failed",
    );
  });

  it("never signs LifeSmart staff in", async () => {
    await working();
    const amir = await account(AMIR.email);
    await t.access().setUserRoleIds(amir.id, ["owner"]);
    expect(where(await signIn(AMIR)).searchParams.get("error")).toBe("SSO_STAFF");
  });

  it("can be required of everyone but owners", async () => {
    const s = await working("require");
    await signIn(AMIR);
    const [amir] = await t.sql.query(`SELECT id FROM "user" WHERE email = $1`, [AMIR.email]);
    const grace = await account("grace@oakfield.example");
    await t.access().orgs.setPrincipal(grace.id, "external");
    await t.access().orgs.addMember(s.org.id, grace.id, "member", null);
    const password = (p: Person) =>
      t.request("/api/auth/sign-in/email", json({ email: p.email, password: p.password }));
    expect((await password(grace)).status).toBe(403);
    expect((await password(s.owner)).status).toBe(200);
    expect(where(await signIn(AMIR)).pathname).not.toBe("/error");
    expect(amir).toBeTruthy();

    const page = await (await t.request(`/o/${s.org.slug}`)).text();
    expect(page).toContain("Continue with Oakfield Academy");
    expect(page).not.toContain("Continue with Google");

    // Taking it away puts passwords back, so nobody is locked out.
    await ok(await s.owner.post(s.api("connection/remove")));
    expect((await password(grace)).status).toBe(200);
  });

  it("goes back to being tried when it points somewhere else", async () => {
    const s = await working("require");
    await t.sql.query(`UPDATE organisation_connection SET issuer = 'https://old.example'`);
    await ok(await connect(s, { clientSecret: "" }));
    const [row] = await t.sql.query(`SELECT enabled, last_ok_at FROM organisation_connection`);
    expect(row).toMatchObject({ enabled: false, last_ok_at: null });
    const [org] = await t.sql.query(`SELECT security FROM organisation WHERE id = $1`, [s.org.id]);
    expect(org!.security).toMatchObject({ sso: false });
  });

  it("refuses addresses inside a network, and people who are not owners", async () => {
    const s = await school();
    for (const issuer of ["http://id.oakfield.example", "https://127.0.0.1", "https://intranet"]) {
      expect((await connect(s, { issuer })).status, issuer).toBe(400);
    }
    const tom = await account("tom@oakfield.example");
    await t.access().orgs.addMember(s.org.id, tom.id, "admin", null);
    expect((await connect({ ...s, owner: tom })).status).toBe(403);
  });

  it("has no way to register a provider except the portal", async () => {
    const s = await school();
    expect((await s.owner.post("/api/auth/sso/register", {})).status).toBe(404);
    expect((await s.owner.get("/api/auth/sso/providers")).status).toBe(404);
    const other = await t.request(
      "/api/auth/sign-in/sso",
      json({ email: "priya@oakfield.example", callbackURL: "/" }),
    );
    expect(other.status).toBe(404);
  });
});

// ---- SAML

const dir = mkdtempSync(join(tmpdir(), "saml-"));
let certificate = "";
let privateKey = "";
beforeAll(() => {
  const at = (name: string) => join(dir, name);
  execFileSync(
    "openssl",
    [
      ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "400", "-subj", "/CN=idp"],
      ...["-keyout", at("key.pem"), "-out", at("cert.pem")],
    ],
    { stdio: "ignore" },
  );
  privateKey = readFileSync(at("key.pem"), "utf8");
  certificate = readFileSync(at("cert.pem"), "utf8").replace(/-----[^-]+-----|\s+/g, "");
});
const IDP = "https://sts.oakfield.example/saml";
const metadata = () =>
  `<EntityDescriptor xmlns="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${IDP}"><IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"><KeyDescriptor use="signing"><KeyInfo xmlns="http://www.w3.org/2000/09/xmldsig#"><X509Data><X509Certificate>${certificate}</X509Certificate></X509Data></KeyInfo></KeyDescriptor><SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${IDP}/login"/></IDPSSODescriptor></EntityDescriptor>`;

function answer(o: {
  acs: string;
  audience: string;
  request: string;
  email: string;
  signed?: boolean;
}) {
  const now = Date.now();
  const time = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const id = `_${crypto.randomUUID()}`;
  const assertion = `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${id}" Version="2.0" IssueInstant="${time(0)}"><saml:Issuer>${IDP}</saml:Issuer><saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:2.0:nameid-format:persistent">person-1</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${o.request}" NotOnOrAfter="${time(5)}" Recipient="${o.acs}"/></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="${time(-1)}" NotOnOrAfter="${time(5)}"><saml:AudienceRestriction><saml:Audience>${o.audience.replace(/&/g, "&amp;")}</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="${time(0)}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:Password</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement><saml:AttributeStatement><saml:Attribute Name="email"><saml:AttributeValue>${o.email}</saml:AttributeValue></saml:Attribute><saml:Attribute Name="firstName"><saml:AttributeValue>Amir</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion>`;
  const xml = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="_${crypto.randomUUID()}" Version="2.0" IssueInstant="${time(0)}" Destination="${o.acs}" InResponseTo="${o.request}"><saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">${IDP}</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>${assertion}</samlp:Response>`;
  if (o.signed === false) return xml;
  const signer = new SignedXml({
    privateKey,
    signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
  });
  signer.addReference({
    xpath: `//*[local-name(.)='Assertion']`,
    digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
    transforms: [
      "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
      "http://www.w3.org/2001/10/xml-exc-c14n#",
    ],
  });
  signer.computeSignature(xml, {
    location: {
      reference: `//*[local-name(.)='Assertion']/*[local-name(.)='Issuer']`,
      action: "after",
    },
  });
  return signer.getSignedXml();
}

describe("SAML", () => {
  async function saml() {
    const s = await school();
    await ok(await s.owner.post(s.api("connection"), { kind: "saml", metadata: metadata() }));
    // Setting the provider up needs our file, before anything is switched on.
    const [{ id }] = (await t.sql.query(`SELECT id FROM organisation_connection`)) as [
      { id: string },
    ];
    const ours = await t.request(`/api/auth/sso/saml2/sp/metadata?providerId=${id}`);
    expect(ours.status).toBe(200);
    expect(await ours.text()).toContain(`/api/auth/sso/saml2/sp/acs/${id}`);
    await t.sql.query(`UPDATE organisation_connection SET enabled = true`);
    const [row] = await t.sql.query(`SELECT id FROM organisation_connection`);
    const base = `${ACCOUNTS}/api/auth/sso/saml2/sp`;
    return {
      ...s,
      acs: `${base}/acs/${String(row!.id)}`,
      audience: `${base}/metadata?providerId=${String(row!.id)}`,
    };
  }
  async function begin() {
    const res = await start({ email: AMIR.email });
    const { url } = await ok<{ url: string }>(res.clone());
    const to = new URL(url);
    expect(to.origin + to.pathname).toBe(`${IDP}/login`);
    const raw = Buffer.from(to.searchParams.get("SAMLRequest")!, "base64");
    const { inflateRawSync } = await import("node:zlib");
    const request = /\bID="([^"]+)"/.exec(inflateRawSync(raw).toString())![1]!;
    return { request, relay: to.searchParams.get("RelayState")!, cookie: cookies(res) };
  }
  /** A browser posting the provider's form: another site, so no cookies of ours. */
  const post = (acs: string, xml: string, relay: string) =>
    t.request(new URL(acs).pathname, {
      method: "POST",
      headers: {
        origin: new URL(IDP).origin,
        "sec-fetch-site": "cross-site",
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        SAMLResponse: Buffer.from(xml).toString("base64"),
        RelayState: relay,
      }).toString(),
    });

  it("signs people in, and will not take the same answer twice", async () => {
    const s = await saml();
    const page = await (await s.owner.get(`/org/${s.org.slug}/sign-on`)).text();
    expect(page).toContain("Certificate ends");
    const { request, relay } = await begin();
    const xml = answer({ ...s, request, email: AMIR.email });
    const back = await post(s.acs, xml, relay);
    expect(where(back).pathname, back.headers.get("location")!).not.toBe("/error");
    const session = await t.request("/api/session", { headers: { cookie: cookies(back) } });
    expect(await session.json()).toMatchObject({ authenticated: true, auth: { amr: ["fed"] } });
    expect(await members(s.org.id)).toContain("amir@oakfield.example member");

    const again = await post(s.acs, xml, relay);
    expect(cookies(again)).not.toContain("session_token");
  });

  it("refuses an answer that is unsigned, changed, or meant for someone else", async () => {
    const s = await saml();
    const cases: Record<string, (request: string) => string> = {
      unsigned: (request) => answer({ ...s, request, email: AMIR.email, signed: false }),
      changed: (request) =>
        answer({ ...s, request, email: AMIR.email }).replace(AMIR.email, "priya@oakfield.example"),
      audience: (request) =>
        answer({ ...s, request, email: AMIR.email, audience: "https://other.example" }),
      unasked: () => answer({ ...s, request: "_made-up", email: AMIR.email }),
    };
    for (const [name, make] of Object.entries(cases)) {
      const { request, relay } = await begin();
      const res = await post(s.acs, make(request), relay);
      expect(cookies(res), name).not.toContain("session_token");
      expect(res.status, name).not.toBe(200);
    }
    expect(await members(s.org.id)).toEqual(["priya@oakfield.example owner"]);
  });

  it("refuses files that are not provider metadata", async () => {
    const s = await school();
    const wrong = [
      "hello",
      metadata().replace(/<KeyDescriptor.*<\/KeyDescriptor>/, ""),
      `<!DOCTYPE a [<!ENTITY b "c">]>${metadata()}`,
      metadata().replace(`${IDP}/login`, "http://127.0.0.1/login"),
    ];
    for (const xml of wrong) {
      const res = await s.owner.post(s.api("connection"), { kind: "saml", metadata: xml });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ field: "metadata" });
    }
  });
});
