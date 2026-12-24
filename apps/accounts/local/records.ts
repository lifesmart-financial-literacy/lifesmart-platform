import type { Sql } from "../src/db";
import { openReview } from "../src/governance/reviews";

const DAY = 86_400_000;
const ago = (days: number, hours = 0) =>
  new Date(Date.now() - days * DAY - hours * 3_600_000).toISOString();

/** The day-to-day traces of a platform in use, so no staff page is empty. */
export async function seedRecords(sql: Sql, ids: Record<string, string>, schoolId: string) {
  const id = () => crypto.randomUUID();
  const add = (table: string, row: Record<string, unknown>) => {
    const keys = Object.keys(row);
    const slots = keys.map((_, i) => "$" + String(i + 1));
    return sql.query(
      `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${slots.join(", ")})`,
      Object.values(row),
    );
  };
  const priya = ids["priya@oakfield.example"]!;
  const owner = "owner@staff.example";

  for (let day = 0; day < 60; day++) {
    // Fewer at weekends, like real life.
    const weekend = [0, 6].includes(new Date(ago(day)).getUTCDay());
    for (let n = 0; n < (weekend ? 2 : 6 + ((day * 7) % 9)); n++) {
      const who = 1 + ((day * 5 + n) % 60);
      await add("sign_in_attempt", {
        id: id(),
        user_id: `sample-${who}`,
        email: `sample${who}@staff.example`,
        ok: true,
        method: ["password", "password", "google", "passkey"][n % 4],
        ip_hash: `seed-${n}`,
        country: "GB",
        device: "Chrome on Windows",
        at: ago(day, n % 9),
      });
    }
    for (let n = 0; n < (day === 12 ? 14 : day % 4); n++) {
      await add("sign_in_attempt", {
        id: id(),
        user_id: priya,
        email: "priya@oakfield.example",
        ok: false,
        method: "password",
        reason: n % 3 === 2 ? "INVALID_CODE" : "INVALID_EMAIL_OR_PASSWORD",
        ip_hash: "seed-9",
        country: "GB",
        device: "Safari on iPhone",
        at: ago(day, 1 + (n % 9)),
      });
    }
  }

  const audit: [string, string | null, Record<string, unknown>][] = [
    ["role.created", "Event lead", { permissions: ["live.sessions.run", "accounts.invites.send"] }],
    [
      "roles.updated",
      ids.staff!,
      { email: "staff@staff.example", before: "intern", after: "staff" },
    ],
    ["org.entitlement.saved", schoolId, { organisation: "Oakfield Academy", tool: "live" }],
    ["user.disabled", "sample-3", { email: "sample3@staff.example", reason: "Left the company" }],
    ["users.exported", "users", { count: 70 }],
    ["mfa.reset", priya, { email: "priya@oakfield.example", reason: "Lost their phone" }],
  ];
  for (const [i, [action, target, detail]] of audit.entries()) {
    await add("audit_log", {
      id: id(),
      actor_id: ids.owner,
      actor_email: owner,
      action,
      target,
      detail: JSON.stringify(detail),
      created_at: ago(i, i),
    });
  }

  // Everyone here has agreed already, so signing in goes straight to the page.
  await sql.query(
    `INSERT INTO policy_acceptance (id, policy_version_id, user_id, accepted_by, via)
     SELECT gen_random_uuid()::text, v.id, u.id, u.email, 'sign-up' FROM "user" u CROSS JOIN policy_version v`,
  );
  await add("policy_version", {
    id: "dpa-1",
    policy: "dpa",
    version: "1",
    url: "https://lifesmartfinance.com/data-processing",
    summary: "How LifeSmart handles your people's information for you.",
    published_at: ago(3, 0),
  });

  await openReview(sql);

  await add("support_request", {
    id: id(),
    user_id: priya,
    email: "priya@oakfield.example",
    topic: "invite",
    message:
      "Two of our teachers never get the invitation email. Could you check it is not blocked?",
    context: JSON.stringify({ organisation: "Oakfield Academy", device: "Chrome on Windows" }),
    created_at: ago(0, 3),
  });
  await add("support_request", {
    id: id(),
    user_id: ids["marcus@harbour.example"],
    email: "marcus@harbour.example",
    topic: "app",
    message: "Can we add five more seats?",
    status: "closed",
    created_at: ago(4),
    closed_at: ago(3),
    closed_by: "admin@staff.example",
  });
  for (const [entity, entityId, body] of [
    ["org", schoolId, "Renewal call booked for March. Priya prefers email."],
    ["user", priya, "Main contact at Oakfield."],
  ]) {
    await add("staff_note", {
      id: id(),
      entity,
      entity_id: entityId,
      author_id: ids.owner,
      author_email: owner,
      body,
      created_at: ago(2),
    });
    await add("entity_tag", { entity, entity_id: entityId, tag: "key-account" });
  }

  await add("feature_flag", {
    key: "new-dashboard",
    description: "The redesigned Home dashboard",
    enabled: true,
    levels: ["staff", "admin"],
    percentage: 25,
    updated_by: owner,
  });
  await add("feature_flag", { key: "quiz-streaks", description: "Daily streaks in the quiz" });
  await add("notice", {
    id: id(),
    kind: "info",
    message: "You can now sign in with a passkey.",
    audience: "signed-in",
    starts_at: ago(6),
    ends_at: ago(1),
    created_by: owner,
  });
  await add("notice", {
    id: id(),
    kind: "warning",
    message: "LifeSmart Live will be updated on Sunday morning.",
    audience: "staff",
    starts_at: ago(-2),
    ends_at: ago(-3),
    created_by: owner,
  });
  await add("email_suppression", { email: "sample3@staff.example", reason: "bounced" });
  await add("oauth_client", {
    id: id(),
    client_id: "networth",
    client_secret: "seed-only-not-a-secret",
    name: "Net Worth Tool",
    redirect_uris: ["https://networth.example/api/auth/callback/lifesmart"],
    scopes: ["openid", "profile", "email"],
    skip_consent: true,
    created_at: ago(90),
    updated_at: ago(10),
    metadata: JSON.stringify({ launcher: true, toolId: "networth" }),
  });
  for (const [label, revoked] of [
    ["Weekly report", null],
    ["Old dashboard", ago(20)],
  ]) {
    await add("api_keys", {
      id: id(),
      app: "accounts",
      label,
      key_prefix: "lsk_seed",
      key_hash: id(),
      created_by: owner,
      created_at: ago(revoked ? 50 : 40),
      last_used_at: ago(1),
      revoked_at: revoked,
    });
  }
  for (const [kind, days] of [
    ["backup", 0.4],
    ["restore", 31],
  ] as const) {
    await add("backup_run", {
      id: id(),
      kind,
      finished_at: ago(days),
      file: "accounts-sample.dump.age",
      bytes: 482_113,
      rows: 23_077,
      seconds: 48,
      made_by: "sample",
    });
  }
  const hook = id();
  await add("webhook_endpoint", {
    id: hook,
    name: "Home",
    url: "https://home.example/webhooks/accounts",
    secret: "seed-only-not-a-secret",
    events: ["user.disabled", "user.roles_changed", "organisation.tool_changed"],
    created_at: ago(30),
  });
  for (const [kind, status, code, error] of [
    ["user.roles_changed", "delivered", 200, null],
    ["organisation.tool_changed", "failed", 500, "Answered 500"],
  ] as const) {
    const event = id();
    await add("webhook_event", { id: event, type: kind, data: "{}", created_at: ago(1) });
    await add("webhook_delivery", {
      id: id(),
      event_id: event,
      endpoint_id: hook,
      status,
      attempts: status === "delivered" ? 1 : 7,
      response_status: code,
      error,
      last_at: ago(1),
    });
  }
}
