import type { Sql } from "../src/db";

/** Groups, requests, branding and a trust for the organisation pages. */
export async function seedPortal(sql: Sql, ids: Record<string, string>, school: string) {
  const id = (email: string) => ids[`${email}@oakfield.example`]!;
  const groups = [
    ["group-maths", "Maths", "department", null],
    ["group-9b", "9B", "class", "group-maths"],
    ["group-pastoral", "Pastoral team", "team", null],
  ] as const;
  for (const [key, name, kind, parent] of groups) {
    await sql.query(
      `INSERT INTO organisation_group (id, organisation_id, parent_id, kind, name)
       VALUES ($1, $2, $3, $4, $5)`,
      [key, school, parent, kind, name],
    );
  }
  await sql.query(
    `INSERT INTO organisation_group_member (group_id, organisation_id, user_id, manager)
     VALUES ('group-9b', $1, $2, true), ('group-maths', $1, $3, false)`,
    [school, id("grace"), id("tom")],
  );
  await sql.query(
    `INSERT INTO access_request (id, user_id, organisation_id, app_id, app_name, tool_id, reason)
     VALUES ('ask-quiz', $1, $2, 'quiz', 'Financial Quiz', 'financial-quiz', 'For my Year 9 class')`,
    [id("grace"), school],
  );
  await sql.query(
    `INSERT INTO organisation_request (id, organisation_id, kind, tool_id, seats, note, created_by)
     VALUES ('ask-seats', $1, 'seats', 'live', 60, 'Two new classes start in January.', $2)`,
    [school, "priya@oakfield.example"],
  );
  await sql.query(
    `UPDATE organisation SET brand_colour = '#7a1f3d', reply_to = $2, account_manager_id = $3,
       contacts = $4::jsonb,
       parent_id = (SELECT id FROM organisation WHERE slug = 'riverside-schools-trust')
     WHERE id = $1`,
    [
      school,
      "office@oakfield.example",
      ids.admin,
      JSON.stringify({ billing: { name: "Bea Bursar", email: "finance@oakfield.example" } }),
    ],
  );
  await sql.query(
    `INSERT INTO organisation_member (organisation_id, user_id, role)
     SELECT id, $1, 'admin' FROM organisation WHERE slug = 'riverside-schools-trust'`,
    [ids["marcus@harbour.example"]],
  );
}
