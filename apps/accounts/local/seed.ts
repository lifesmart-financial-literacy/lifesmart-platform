import type { createApp } from "../src/app";
import { hashInviteToken, neonAccessStore } from "../src/access";
import type { Sql } from "../src/db";
import type { Env } from "../src/env";
import { seedBilling } from "./billing";
import { LOCAL_PASSWORD } from "./password";
import { seedPortal } from "./portal";
import { seedRecords } from "./records";
import type { FakeStripe } from "./stripe";

const STAFF = [
  ["Olive Owner", "owner", "owner"],
  ["Adam Admin", "admin", "admin"],
  ["Leah Leadership", "leadership", "leadership"],
  ["Sam Staff", "staff", "staff"],
  ["Ines Intern", "intern", "intern"],
  ["Vik Viewer", "viewer", "viewer"],
] as const;

const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);

/**
 * Fake people and organisations in every state the screens have to show. Uses the real sign-up
 * endpoint and stores, so the data is always shaped the way the app writes it.
 */
export async function seed(
  app: ReturnType<typeof createApp>,
  env: Env,
  sql: Sql,
  stripe: FakeStripe,
  fetch: typeof globalThis.fetch,
) {
  const access = neonAccessStore(env);
  await access.ensureSystemRoles();
  const origin = new URL(env.ACCOUNTS_URL).origin;

  async function person(name: string, email: string): Promise<string> {
    const res = await app.request(
      `${origin}/api/auth/sign-up/email`,
      {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ name, email, password: LOCAL_PASSWORD }),
      },
      env,
    );
    if (!res.ok) throw new Error(`Could not create ${email}: ${await res.text()}`);
    const { user } = (await res.json()) as { user: { id: string } };
    await sql.query(`UPDATE "user" SET email_verified = true WHERE id = $1`, [user.id]);
    return user.id;
  }

  const ids: Record<string, string> = {};
  // Browser tests run on two screen sizes at once. An owner each keeps them under the limit on
  // changes a minute.
  const staff = [
    ...STAFF,
    ...(process.env.SECOND_OWNER ? [["Omar Owner", "owner2", "owner"] as const] : []),
  ];
  for (const [name, key, role] of staff) {
    const id = await person(name, `${key}@staff.example`);
    ids[key] = id;
    await access.setUserRoleIds(id, [role]);
    await access.setStaffProfile(id, {
      ...(await access.getStaffProfile(id)),
      jobTitle: name.split(" ")[1] === "Intern" ? "Content intern" : "Programme lead",
      employeeType: role === "intern" ? "intern" : "full-time",
    });
  }

  const school = await access.orgs.create({
    name: "Oakfield Academy",
    kind: "school",
    country: "GB",
    signupPolicy: "invite",
    domains: ["oakfield.example"],
    entitlements: [
      { toolId: "live", seats: 40 },
      { toolId: "networth", seats: 200 },
    ],
  });
  await access.orgs.verifyDomain(school.id, "oakfield.example", "staff");
  const trial = await access.orgs.create({
    name: "Harbour Credit Union",
    kind: "business",
    country: "GB",
    domains: ["harbour.example"],
    entitlements: [{ toolId: "live", status: "trial", seats: 5, endsAt: inDays(6).toISOString() }],
  });
  const paused = await access.orgs.create({ name: "Northgate Youth Trust", kind: "charity" });
  await access.orgs.setStatus(paused.id, "suspended");

  const members = [
    ["Priya Shah", "priya@oakfield.example", school.id, "owner"],
    ["Tom Bell", "tom@oakfield.example", school.id, "admin"],
    ["Grace Okoro", "grace@oakfield.example", school.id, "member"],
    ["Marcus Webb", "marcus@harbour.example", trial.id, "owner"],
  ] as const;
  for (const [name, email, org, role] of members) {
    const id = await person(name, email);
    ids[email] = id;
    await access.orgs.setPrincipal(id, "external");
    // A new account starts as staff, in LifeSmart's own organisation.
    await sql.query(`DELETE FROM organisation_member WHERE user_id = $1`, [id]);
    await sql.query(`DELETE FROM user_org_context WHERE user_id = $1`, [id]);
    await access.orgs.addMember(org, id, role, ids.owner!);
  }
  // One person in two organisations, for the switcher.
  await access.orgs.addMember(trial.id, ids["tom@oakfield.example"]!, "member", ids.owner!);

  const invites = [
    ["new.starter@staff.example", "Nia New", inDays(7), null, "invite-pending"],
    ["late@staff.example", "Leo Late", inDays(-2), null, "invite-expired"],
    ["revoked@staff.example", "Rae Revoked", inDays(7), null, "invite-revoked"],
    ["teacher@oakfield.example", "Theo Teacher", inDays(7), school.id, "invite-school"],
  ] as const;
  for (const [email, name, expiresAt, org, token] of invites) {
    const invite = await access.createInvite({
      email,
      name,
      invitedBy: ids.owner!,
      tokenHash: await hashInviteToken(token),
      expiresAt,
      organisationId: org,
      orgRole: org ? "member" : null,
      principal: org ? "external" : "employee",
    });
    if (token === "invite-revoked") await access.revokeInvite(invite.id);
  }

  for (let i = 1; i <= 60; i++) {
    await sql.query(
      `INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at, principal)
       VALUES ($1, $2, $3, $4, now() - make_interval(days => $5), now(), 'employee')`,
      [`sample-${i}`, `Sample Person ${i}`, `sample${i}@staff.example`, i % 4 !== 0, i],
    );
  }
  await sql.query(
    `UPDATE "user" SET banned = true, ban_reason = 'Left the company' WHERE id = 'sample-3'`,
  );
  for (const [i, status] of ["delivered", "opened", "bounced", "failed", "sent"].entries()) {
    await access.recordEmail({
      toEmail: `sample${i + 1}@staff.example`,
      subject: "You have been invited to LifeSmart",
      template: "invite",
      status,
      error: status === "failed" ? "Mailbox not found" : null,
    });
  }
  for (const [name, kind] of [
    ["Riverside Schools Trust", "trust"],
    ["Bright Futures CIC", "partner"],
  ] as const) {
    await access.orgs.create({ name, kind, country: "GB" });
  }
  await seedPortal(sql, ids, school.id);
  await seedBilling({ env, sql, access, fetch }, stripe, { school: school.id, trial: trial.id });
  await seedRecords(sql, ids, school.id);
  return { ids, school, trial, paused };
}
