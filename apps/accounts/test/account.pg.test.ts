import { describe, expect, it } from "vitest";
import { createOTP } from "@better-auth/utils/otp";
import { hashInviteToken } from "../src/access";
import { cookieFrom, json } from "./helpers";
import { usePgApp } from "./pg";

const t = usePgApp();
type Person = Awaited<ReturnType<typeof t.person>>;

const stale = (p: Person) =>
  t.sql.query(`UPDATE "session" SET created_at = now() - interval '2 hours' WHERE user_id = $1`, [
    p.id,
  ]);
const link = (subject: RegExp, to?: string) => {
  const mail = [...t.mails].reverse().find((m) => subject.test(m.subject) && (!to || m.to === to));
  if (!mail) throw new Error(`no mail ${subject}: ${t.mails.map((m) => m.subject).join(" | ")}`);
  return new URL(/https?:\/\/\S+token=\S+/.exec(mail.text)![0]);
};
const token = (subject: RegExp, to?: string) => link(subject, to).searchParams.get("token")!;
const code = (subject: RegExp) =>
  /\b\d{6}\b/.exec([...t.mails].reverse().find((m) => subject.test(m.subject))!.subject)![0];
const kinds = async (p: Person) =>
  (await t.sql.query(`SELECT type FROM security_event WHERE user_id = $1`, [p.id])).map(
    (r) => r.type,
  );
const anon = (path: string, body: unknown) => t.request(path, json(body));

describe("confirming it is you", () => {
  it("asks again before a sensitive change once a sign-in is old", async () => {
    const ada = await t.person("ada@home.example");
    expect((await ada.post("/api/me/export")).status).toBe(200);
    await stale(ada);
    const refused = await ada.post("/api/me/export");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: "STEP_UP_REQUIRED" });

    const wrong = await ada.post("/api/me/step-up", { method: "password", value: "nope" });
    expect(wrong.status).toBe(400);
    expect((await ada.post("/api/me/export")).status).toBe(403);
    const right = await ada.post("/api/me/step-up", { method: "password", value: ada.password });
    expect(right.status).toBe(200);
    expect((await ada.post("/api/me/export")).status).toBe(200);
  });

  it("covers Better Auth's own endpoints too", async () => {
    const ada = await t.person("ada@home.example");
    await stale(ada);
    // Without the cached copy of the session, which still has the original sign-in time.
    const cookie = ada.cookie.replace(/[^;]*session_data=[^;]*;?/, "");
    const res = await t.request("/api/auth/passkey/generate-register-options", {
      headers: { cookie },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "STEP_UP_REQUIRED" });
  });

  it("does not let one session's proof cover another", async () => {
    const ada = await t.person("ada@home.example");
    const other = cookieFrom(
      await t.request(
        "/api/auth/sign-in/email",
        json({ email: ada.email, password: ada.password }),
      ),
    );
    await stale(ada);
    await ada.post("/api/me/step-up", { method: "password", value: ada.password });
    const res = await t.request(
      "/api/me/export",
      json({}, "https://accounts.lifesmartfinance.com", other),
    );
    expect(res.status).toBe(403);
  });

  it("needs a same-site request and a session", async () => {
    const ada = await t.person("ada@home.example");
    const cross = await t.request("/api/me/export", json({}, "https://evil.example", ada.cookie));
    expect(cross.status).toBe(403);
    expect((await anon("/api/me/export", {})).status).toBe(401);
  });
});

describe("changing email", () => {
  it("moves only once the new address confirms, and tells the old one", async () => {
    const ada = await t.person("ada@home.example");
    expect((await ada.post("/api/me/email", { newEmail: "ada@new.example" })).status).toBe(200);
    const [before] = await t.sql.query(`SELECT email FROM "user" WHERE id = $1`, [ada.id]);
    expect(before!.email).toBe("ada@home.example");
    expect(await (await ada.get("/security/sign-in")).text()).toContain("ada@new.example");

    const confirm = link(/confirm/i, "ada@new.example");
    // Opening the link only asks: mail scanners open links too.
    expect((await t.request(confirm.pathname + confirm.search)).status).toBe(200);
    const [still] = await t.sql.query(`SELECT email FROM "user" WHERE id = $1`, [ada.id]);
    expect(still!.email).toBe("ada@home.example");

    const value = confirm.searchParams.get("token");
    expect((await anon("/api/email-change/confirm", { token: value })).status).toBe(200);
    const [after] = await t.sql.query(`SELECT email, email_verified FROM "user" WHERE id = $1`, [
      ada.id,
    ]);
    expect(after).toMatchObject({ email: "ada@new.example", email_verified: true });
    expect((await anon("/api/email-change/confirm", { token: value })).status).toBe(400);
    expect(t.mails.some((m) => m.to === "ada@home.example")).toBe(true);
    expect(await kinds(ada)).toContain("email_changed");
  });

  it("can be undone from the old address, which signs everyone out", async () => {
    const ada = await t.person("ada@home.example");
    await ada.post("/api/me/email", { newEmail: "thief@bad.example" });
    const stop = token(/./, "ada@home.example");
    await anon("/api/email-change/confirm", { token: token(/./, "thief@bad.example") });
    expect((await anon("/api/email-change/stop", { token: stop })).status).toBe(200);
    const [row] = await t.sql.query(`SELECT email FROM "user" WHERE id = $1`, [ada.id]);
    expect(row!.email).toBe("ada@home.example");
    expect((await ada.get("/")).status).toBe(302);
  });

  it("does not reveal that an address is taken", async () => {
    const ada = await t.person("ada@home.example");
    await t.person("bob@home.example");
    const res = await ada.post("/api/me/email", { newEmail: "bob@home.example" });
    expect(res.status).toBe(200);
    const [row] = await t.sql.query(`SELECT email FROM "user" WHERE id = $1`, [ada.id]);
    expect(row!.email).toBe("ada@home.example");
  });
});

describe("account recovery", () => {
  it("waits a day, then removes the second step and signs every device out", async () => {
    const ada = await t.person("ada@home.example");
    await t.sql.query(
      `INSERT INTO passkey (id, public_key, user_id, credential_id, counter, device_type, backed_up)
       VALUES ('pk', 'x', $1, 'cred', 0, 'singleDevice', false)`,
      [ada.id],
    );
    expect((await anon("/api/recovery", { email: ada.email })).status).toBe(200);
    const value = token(/get back into/i);
    expect((await anon("/api/recovery/finish", { token: value })).status).toBe(400);
    expect((await anon("/api/recovery/start", { token: value })).status).toBe(200);
    expect((await anon("/api/recovery/finish", { token: value })).status).toBe(400);
    expect(await (await t.request(`/recover/start?token=${value}`)).text()).toContain(
      "Not quite yet",
    );

    await t.sql.query(`UPDATE recovery_request SET ready_at = now() - interval '1 minute'`);
    expect((await anon("/api/recovery/finish", { token: value })).status).toBe(200);
    expect(await t.sql.query(`SELECT id FROM passkey`)).toHaveLength(0);
    expect((await ada.get("/")).status).toBe(302);
    expect(t.mails.at(-1)!.subject).toMatch(/password/i);
  });

  it("can be stopped from the warning email", async () => {
    const ada = await t.person("ada@home.example");
    await anon("/api/recovery", { email: ada.email });
    const value = token(/get back into/i);
    await anon("/api/recovery/start", { token: value });
    const stop = token(/someone is recovering/i);
    expect((await anon("/api/recovery/stop", { token: stop })).status).toBe(200);
    await t.sql.query(`UPDATE recovery_request SET ready_at = now() - interval '1 minute'`);
    expect((await anon("/api/recovery/finish", { token: value })).status).toBe(400);
  });

  it("answers the same for an address without an account", async () => {
    const res = await anon("/api/recovery", { email: "nobody@home.example" });
    expect(res.status).toBe(200);
    expect(t.mails).toHaveLength(0);
  });

  it("sends staff who must use two-step to an admin instead", async () => {
    const owner = await t.person("owner@staff.example", { roles: ["owner"] });
    await anon("/api/recovery", { email: owner.email });
    expect(t.mails.at(-1)!.text).toMatch(/owner or admin/);
    expect(await t.sql.query(`SELECT id FROM recovery_request`)).toHaveLength(0);
  });
});

describe("recovery email", () => {
  it("counts only after the code is entered", async () => {
    const ada = await t.person("ada@home.example");
    await ada.post("/api/me/recovery-email", { recoveryEmail: "backup@other.example" });
    const sent = code(/./);
    const wrong = sent === "111111" ? "222222" : "111111";
    expect((await ada.post("/api/me/recovery-email/verify", { code: wrong })).status).toBe(400);
    expect((await ada.post("/api/me/recovery-email/verify", { code: sent })).status).toBe(200);
    await anon("/api/recovery", { email: ada.email });
    expect(t.mails.at(-1)!.to).toBe("backup@other.example");
  });
});

describe("invitations for people who already have an account", () => {
  async function school() {
    const access = t.access();
    const org = await access.orgs.create({ name: "Oakfield", kind: "school" });
    const token = "invite-token";
    const invite = await access.createInvite({
      email: "ada@home.example",
      name: null,
      invitedBy: null,
      tokenHash: await hashInviteToken(token),
      expiresAt: new Date(Date.now() + 60_000),
      organisationId: org.id,
      orgRole: "member",
      principal: "external",
    });
    return { access, org, token, invite };
  }
  const external = async (email: string) => {
    const p = await t.person(email);
    await t.sql.query(`DELETE FROM organisation_member WHERE user_id = $1`, [p.id]);
    await t.access().orgs.setPrincipal(p.id, "external");
    return p;
  };

  it("asks before joining, and only the invited person can accept", async () => {
    const ada = await external("ada@home.example");
    const bob = await external("bob@home.example");
    const { access, org, token } = await school();
    const res = await t.request(`/invite?token=${token}`);
    expect(res.headers.get("location")).toBe(`/invite/accept?token=${token}`);
    expect(await access.orgs.listMembers(org.id)).toHaveLength(0);

    expect((await bob.post("/api/me/invites/accept", { token })).status).toBe(403);
    const page = await (await ada.get(`/invite/accept?token=${token}`)).text();
    expect(page).toContain("Join Oakfield");
    expect((await ada.post("/api/me/invites/accept", { token })).status).toBe(200);
    expect((await access.orgs.listMembers(org.id)).map((m) => m.userId)).toEqual([ada.id]);
    expect((await ada.post("/api/me/invites/accept", { token })).status).toBe(404);
  });

  it("does not join anyone just because they sign in", async () => {
    const ada = await external("ada@home.example");
    const { access, org } = await school();
    await t.request("/api/auth/sign-in/email", json({ email: ada.email, password: ada.password }));
    expect(await access.orgs.listMembers(org.id)).toHaveLength(0);
  });

  it("shows a waiting invitation on home once the address is confirmed, and can decline it", async () => {
    const ada = await external("ada@home.example");
    const { invite } = await school();
    expect(await (await ada.get("/")).text()).not.toContain("Oakfield");
    await t.sql.query(`UPDATE "user" SET email_verified = true WHERE id = $1`, [ada.id]);
    expect(await (await ada.get("/")).text()).toContain("Oakfield");
    expect((await ada.post("/api/me/invites/decline", { id: invite.id })).status).toBe(200);
    expect(await (await ada.get("/")).text()).not.toContain("Oakfield");
  });
});

describe("devices, names and activity", () => {
  it("names and signs out only your own devices", async () => {
    const ada = await t.person("ada@home.example");
    const bob = await t.person("bob@home.example");
    const [session] = await t.sql.query(`SELECT id FROM "session" WHERE user_id = $1`, [ada.id]);
    const id = session!.id as string;
    expect((await bob.post("/api/me/sessions/rename", { id, name: "x" })).status).toBe(404);
    expect((await bob.post("/api/me/sessions/revoke", { id })).status).toBe(404);
    await ada.post("/api/me/sessions/rename", { id, name: "Kitchen laptop" });
    expect(await (await ada.get("/security/devices")).text()).toContain("Kitchen laptop");
  });

  it("records what happened, once seen it stops being new", async () => {
    const ada = await t.person("ada@home.example");
    await ada.post("/api/auth/change-password", {
      currentPassword: ada.password,
      newPassword: "another long passphrase here",
    });
    expect(await kinds(ada)).toContain("password_changed");
    const home = await (await ada.get("/")).text();
    expect(home).toMatch(/Password changed/i);
    await ada.get("/security/activity");
    const [row] = await t.sql.query(`SELECT * FROM user_setting WHERE user_id = $1`, [ada.id]);
    expect(row).toBeTruthy();
    expect(t.mails.some((m) => /password/i.test(m.subject))).toBe(true);
  });

  it("escapes names people choose", async () => {
    const ada = await t.person("ada@home.example", { name: "<img src=x onerror=alert(1)>" });
    for (const path of ["/", "/profile", "/security"]) {
      expect(await (await ada.get(path)).text()).not.toContain("<img src=x");
    }
  });
});

describe("two-step sign-in", () => {
  it("adds an authenticator app and records it", async () => {
    const ada = await t.person("ada@home.example");
    const res = await ada.post("/api/auth/two-factor/enable", { password: ada.password });
    const { totpURI, backupCodes } = (await res.json()) as {
      totpURI: string;
      backupCodes: string[];
    };
    expect(backupCodes.length).toBeGreaterThan(5);
    const uri = new URL(totpURI);
    const raw = uri.searchParams.get("secret")!;
    const bits = [...raw]
      .map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"))
      .join("");
    const secret = String.fromCharCode(
      ...(bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)),
    );
    const totp = await createOTP(secret, { digits: 6, period: 30 }).totp();
    expect((await ada.post("/api/auth/two-factor/verify-totp", { code: totp })).status).toBe(200);
    expect(await kinds(ada)).toContain("totp_on");
  });
});

describe("display, setup, help and export", () => {
  it("saves display choices and applies them to every page", async () => {
    const ada = await t.person("ada@home.example");
    expect((await ada.post("/api/me/display", { textSize: "huge" })).status).toBe(400);
    expect((await ada.post("/api/me/display", { textSize: "larger" })).status).toBe(200);
    expect(await (await ada.get("/")).text()).toContain('data-text="larger"');
  });

  it("offers setup until it is finished or skipped", async () => {
    const ada = await t.person("ada@home.example");
    expect((await ada.get("/?welcome=1")).headers.get("location")).toBe("/setup");
    expect(await (await ada.get("/")).text()).toContain("Finish setting up");
    await ada.get("/setup/done");
    expect(await (await ada.get("/")).text()).not.toContain("Finish setting up");
  });

  it("sends a support request to admins with safe details only", async () => {
    await t.person("owner@staff.example", { roles: ["owner"] });
    const ada = await t.person("ada@home.example");
    const res = await ada.post("/api/me/support", {
      topic: "other",
      message: "The quiz will not open for me.",
      page: "/reset-password?token=secret",
    });
    expect(res.status).toBe(200);
    const [row] = await t.sql.query(`SELECT * FROM support_request`);
    expect(JSON.stringify(row)).not.toContain("secret");
    expect(t.mails.at(-1)!.to).toBe("owner@staff.example");
  });

  it("exports the account without any secrets", async () => {
    const ada = await t.person("ada@home.example");
    const text = await (await ada.post("/api/me/export")).text();
    expect(text).toContain("ada@home.example");
    for (const word of [
      'password":',
      "tokenHash",
      "token_hash",
      "secret",
      ada.cookie.split("=")[1]!.slice(0, 20),
    ]) {
      expect(text).not.toContain(word);
    }
  });

  it("ignores work details sent by a member of an outside organisation", async () => {
    const ada = await t.person("ada@home.example");
    await t.access().orgs.setPrincipal(ada.id, "external");
    const res = await t.request("/api/profile/me", {
      ...json(
        { name: "Ada L", jobTitle: "CEO" },
        "https://accounts.lifesmartfinance.com",
        ada.cookie,
      ),
      method: "PATCH",
    });
    expect(res.status).toBe(200);
    expect((await t.access().getStaffProfile(ada.id)).jobTitle ?? "").toBe("");
  });
});
