import { afterEach, describe, expect, it } from "vitest";
import { checkAuditLog, checkChain } from "../src/governance/audit-chain";
import { checkHealth } from "../src/health";
import { runDueJobs } from "../src/jobs";
import {
  resealSecrets,
  rotateSigningKeys,
  seal,
  sealedWithOlder,
  unseal,
  versionedSecrets,
  withCurrentSignatures,
} from "../src/secrets";
import { cookieFrom } from "./helpers";
import { usePgApp } from "./pg";

const t = usePgApp();
const FIRST = t.env.BETTER_AUTH_SECRET;
const SECOND = "second-secret-0123456789-abcdefghijklmnopqrstuv";

afterEach(() => {
  t.env.BETTER_AUTH_SECRET = FIRST;
  delete t.env.BETTER_AUTH_SECRETS;
  delete t.env.BETTER_AUTH_SECRET_V1;
  delete t.env.BETTER_AUTH_SECRET_V2;
  delete t.env.BETTER_AUTH_OLD_SIGNATURES;
});

const session = (cookie: string) => t.request("/api/session", { headers: { cookie } });
const jobs = () => ({
  env: t.env,
  sql: t.sql,
  access: t.access(),
  fetch: t.fetch,
  auth: t.auth(),
});

async function webhook() {
  await t.sql.query(
    `INSERT INTO webhook_endpoint (id, name, url, secret, events) VALUES ('w', 'w', 'https://w.example', $1, '{}')`,
    [await seal(t.env, "whsec_plain")],
  );
}
const stored = async () =>
  String((await t.sql.query(`SELECT secret FROM webhook_endpoint`))[0]!.secret);

describe("replacing the secret", () => {
  it("keeps people signed in, and gives them a cookie that outlives the old secret", async () => {
    const ada = await t.person("ada@visitor.example");
    t.env.BETTER_AUTH_SECRETS = `1:${SECOND}`;
    expect((await session(ada.cookie)).status).toBe(200);

    // The next time their session is extended, the cookie is signed with the new one.
    await t.sql.query(`UPDATE session SET expires_at = now() + interval '20 days'`);
    const page = await t.request("/api/auth/get-session?disableCookieCache=true", {
      headers: { cookie: ada.cookie },
    });
    const fresh = cookieFrom(page);
    expect(fresh).toContain("session_token");

    t.env.BETTER_AUTH_SECRET = SECOND;
    expect((await session(fresh)).status).toBe(200);
    expect((await session(ada.cookie)).status).toBe(401);
  });

  it("signs everyone out when the old secret has leaked", async () => {
    const ada = await t.person("ada@visitor.example");
    await webhook();
    t.env.BETTER_AUTH_SECRETS = `1:${SECOND}`;
    t.env.BETTER_AUTH_OLD_SIGNATURES = "refuse";
    expect((await session(ada.cookie)).status).toBe(401);
    // What it encrypted can still be read, so nobody has to set anything up again.
    expect(await unseal(t.env, await stored())).toBe("whsec_plain");
  });

  it("does not sign anything the old secret did not", async () => {
    t.env.BETTER_AUTH_SECRETS = `1:${SECOND}`;
    const forged = `lifesmart.session_token=${encodeURIComponent(`token.${"A".repeat(43)}=`)}`;
    const kept = `${forged}; other.thing=1; lifesmart.broken=%E0%A4%A; lifesmart.x=plain`;
    expect(await withCurrentSignatures(t.env, "lifesmart", kept)).toBe(kept);
  });

  it("moves everything stored to the new secret, so the old one can go", async () => {
    const ada = await t.person("ada@visitor.example");
    await webhook();
    const setup = await ada.post("/api/auth/two-factor/enable", { password: ada.password });
    expect(setup.status, await setup.clone().text()).toBe(200);
    expect((await t.request("/api/auth/jwks")).status).toBe(200);

    t.env.BETTER_AUTH_SECRETS = `1:${SECOND}`;
    expect(await sealedWithOlder(t.env, t.sql)).toBe(4);
    await runDueJobs(jobs(), { force: true });
    expect(await sealedWithOlder(t.env, t.sql)).toBe(0);
    expect(await resealSecrets({ env: t.env, sql: t.sql })).toEqual({ resealed: 0, waiting: 0 });

    // Without the first secret anywhere.
    t.env.BETTER_AUTH_SECRET = SECOND;
    expect(await unseal(t.env, await stored())).toBe("whsec_plain");
    const [row] = await t.sql.query(`SELECT secret, backup_codes FROM two_factor`);
    expect(await unseal(t.env, String(row!.secret))).toMatch(/^\S{16,}$/);
    expect(JSON.parse(await unseal(t.env, String(row!.backup_codes)))).toHaveLength(10);

    // And once more, from one version to the next.
    t.env.BETTER_AUTH_SECRETS = `2:third-secret-0123456789-abcdefghijklmnopqrstu,1:${SECOND}`;
    expect((await resealSecrets({ env: t.env, sql: t.sql })).waiting).toBe(0);
    expect(await stored()).toMatch(/^\$ba\$2\$/);
  });

  it("says so when something stored cannot be read at all", async () => {
    await webhook();
    t.env.BETTER_AUTH_SECRET = SECOND;
    t.env.BETTER_AUTH_SECRETS = `1:${SECOND}`;
    await expect(resealSecrets({ env: t.env, sql: t.sql })).rejects.toThrow(/1 stored secrets/);
  });

  it("does the same with one version in each secret, and the old ones can then go", async () => {
    const ada = await t.person("ada@visitor.example");
    await webhook();
    t.env.BETTER_AUTH_SECRET_V1 = SECOND;
    expect((await session(ada.cookie)).status).toBe(200);
    expect(await unseal(t.env, await stored())).toBe("whsec_plain");

    t.env.BETTER_AUTH_SECRET_V2 = "third-secret-0123456789-abcdefghijklmnopqrstuvw";
    expect(versionedSecrets(t.env)?.map((s) => s.version)).toEqual([2, 1]);
    expect((await session(ada.cookie)).status).toBe(200);
    expect((await resealSecrets(jobs())).waiting).toBe(0);

    delete t.env.BETTER_AUTH_SECRET_V1;
    Object.assign(t.env, { BETTER_AUTH_SECRET: undefined });
    expect(await unseal(t.env, await stored())).toBe("whsec_plain");
    const { checks } = await checkHealth(t.env, t.sql);
    expect(checks.find((c) => c.name === "config")?.ok).toBe(true);
  });

  it("still checks audit log signatures made with the old secret", async () => {
    await t.access().audit({ actorId: null, actorEmail: "a@b.co", action: "x", target: "y" });
    await checkAuditLog(jobs());
    t.env.BETTER_AUTH_SECRETS = `1:${SECOND}`;
    expect(await checkChain(t.env, t.sql)).toMatchObject({ ok: true, unreadable: 0 });
    await t.sql.query(`UPDATE audit_checkpoint SET signature = 'made up'`);
    expect((await checkChain(t.env, t.sql)).ok).toBe(false);
  });

  it("explains a list that is written wrongly, and health reports it", async () => {
    for (const bad of ["new", "1:a,1:b", "x:abc"]) {
      expect(() => versionedSecrets({ ...t.env, BETTER_AUTH_SECRETS: bad })).toThrow(
        /BETTER_AUTH_SECRETS/,
      );
    }
  });
});

describe("the key that signs tokens for apps", () => {
  const keys = async () =>
    ((await (await t.request("/api/auth/jwks")).json()) as { keys: { kid: string }[] }).keys;

  it("is replaced after its time, while apps can still check older tokens", async () => {
    const [first] = await keys();
    // One made before keys had an end date, and used for longer than a key should be.
    await t.sql.query(
      `UPDATE jwks SET expires_at = NULL, created_at = now() - interval '200 days'`,
    );
    expect(await rotateSigningKeys({ sql: t.sql })).toEqual({ ending: 1, removed: 0 });

    const ada = await t.person("ada@visitor.example");
    const token = await t.auth().api.signJWT({
      body: { payload: { sub: ada.id } },
      headers: new Headers({ cookie: ada.cookie }),
    });
    const { kid } = JSON.parse(atob(token.token.split(".")[0]!)) as { kid: string };
    expect(kid).not.toBe(first!.kid);
    expect((await keys()).map((k) => k.kid).sort()).toEqual([first!.kid, kid].sort());

    await t.sql.query(`UPDATE jwks SET expires_at = now() - interval '61 days' WHERE id = $1`, [
      first!.kid,
    ]);
    expect((await rotateSigningKeys({ sql: t.sql })).removed).toBe(1);
    expect((await keys()).map((k) => k.kid)).toEqual([kid]);
  });
});

describe("backups", () => {
  it("shows them in Admin, and tells owners once a day when they stop", async () => {
    const owner = await t.person("owner@lifesmart.example", { roles: ["owner"] });
    await runDueJobs(jobs(), { force: true });
    const late = () => t.mails.filter((m) => m.subject.includes("has not been backed up"));
    expect(late()).toHaveLength(0);

    await t.sql.query(
      `INSERT INTO backup_run (id, kind, finished_at, file, bytes, rows, seconds, made_by)
       VALUES ('a', 'backup', now() - interval '3 days', 'f', 1, 1, 1, 'x')`,
    );
    await runDueJobs(jobs(), { force: true });
    await runDueJobs(jobs(), { force: true });
    expect(late().map((m) => m.to)).toEqual([owner.email]);
    const html = await (await owner.get("/admin/system")).text();
    expect(html).toMatch(/Last backup[\s\S]*Late[\s\S]*Not set up/);
  });
});

it("wrong secrets are named by the health check", async () => {
  t.env.BETTER_AUTH_SECRETS = "oops";
  const { checks } = await checkHealth(t.env, t.sql);
  expect(checks.find((c) => c.name === "config")?.detail).toContain("BETTER_AUTH_SECRETS");
});
