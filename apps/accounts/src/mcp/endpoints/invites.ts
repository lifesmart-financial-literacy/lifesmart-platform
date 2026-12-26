/** Invitations: one at a time, in bulk, saved wording, and links many people can use. */
import { z } from "zod";
import { EMPLOYEE_TYPES } from "../../staff";
import { change, list } from "../define";
import { f, q, type Endpoint, type Fault } from "../types";
import { like } from "./people";

const category = "invites" as const;
const ID = { id: q.id("The invitation, from invites_list.") };
const NO_EMAIL: Fault = {
  status: 503,
  code: "email_disabled",
  why: "Email is not set up here, so nothing was sent.",
};
const GONE: Fault = {
  status: 404,
  code: "not_found",
  why: "There is no such invitation, or it was already used or taken back.",
};
const STATE = `CASE WHEN i.accepted_at IS NOT NULL THEN 'accepted' WHEN i.revoked_at IS NOT NULL THEN 'revoked'
  WHEN i.expires_at <= now() THEN 'expired' ELSE 'waiting' END`;
const LEVEL = "For staff: owner, admin, leadership, staff, intern or viewer.";
const work = {
  jobTitle: q.maybe("Their job.", 100),
  employeeType: q.pick("How they work for LifeSmart.", EMPLOYEE_TYPES).optional(),
  message: q.maybe("A few words to put in the email.", 1000),
  days: q.int("Days it can be used for.", 1, 90).optional(),
};
const swept = {
  done: f.num("How many worked."),
  failed: f.list("Ids that did not."),
  left: f.num("How many are still to do. Call again with failed as skip until this is 0."),
};

export const inviteEndpoints: Endpoint[] = [
  list({
    name: "invites_list",
    path: "/invites",
    category,
    summary: "Invitations",
    description: "Every invitation, newest first, with where it got to.",
    when: "somebody says they never got one, or you want to see who has not joined.",
    not: "whether the email arrived. logs_emails_list has that.",
    input: {
      q: q.search("Part of a name or address."),
      state: q.pick("Only these.", ["waiting", "accepted", "expired", "revoked"]).optional(),
      organisationId: q.maybe("Only to this organisation. Send staff for LifeSmart's own."),
    },
    columns: {
      id: ["i.id", f.text("The invitation.")],
      email: ["i.email", f.text("Who it went to.")],
      name: ["i.name", f.textOr("Their name.")],
      state: [STATE, f.text("waiting, accepted, expired or revoked.")],
      organisationId: [
        "i.organisation_id",
        f.textOr("To which organisation. Null: LifeSmart staff."),
      ],
      orgRole: ["i.org_role", f.textOr("Their role there.")],
      roleIds: [
        "ARRAY(SELECT r.role_id FROM invite_role r WHERE r.invite_id = i.id ORDER BY 1)",
        f.list("Staff roles they will get."),
      ],
      createdAt: ["i.created_at", f.time("When it was made.")],
      expiresAt: ["i.expires_at", f.time("When it stops working.")],
      lastRemindedAt: ["i.last_reminded_at", f.timeOr("When it last reminded them.")],
    },
    from: "invite i",
    tables: ["invite", "invite_role"],
    where: (i, p) => [
      i.q && `(i.email ILIKE ${p(like(i.q))} OR i.name ILIKE ${p(like(i.q))})`,
      i.state && `${STATE} = ${p(i.state)}`,
      i.organisationId && `coalesce(i.organisation_id, 'staff') = ${p(i.organisationId)}`,
    ],
    order: { by: "i.created_at", type: "timestamptz" },
    key: "i.id",
    omits: "The link in the email. It signs somebody up, so it is never given out.",
    covers: ["GET /api/admin/invites"],
    example: { state: "waiting" },
  }),
  change({
    name: "invites_create",
    path: "/invites",
    route: "POST /api/admin/invites",
    category,
    kind: "write",
    summary: "Invite somebody",
    description:
      "Emails one person an invitation, to LifeSmart with accessLevel, or to an organisation with organisationId and role.",
    when: "one person should join.",
    not: "a list of people. invites_bulk_check and invites_bulk_send do ten at a time.",
    input: {
      email: z.email().max(254).describe("Where to send it."),
      name: q.maybe("Their name.", 100),
      accessLevel: q.maybe(LEVEL, 20),
      roleIds: q.ids("Or exact roles, from rbac_roles_list.", 20).optional(),
      organisationId: q.maybe("The organisation to join."),
      role: q.pick("Their role there.", ["owner", "admin", "member"]).optional(),
      ...work,
    },
    output: { id: f.text("The invitation."), expiresAt: f.timeOr("When it stops working.") },
    pick: (d) => ({ id: d.invite.id, expiresAt: d.invite.expiresAt }),
    tables: ["invite", "invite_role", "email_log"],
    effects: "Adds the invitation and sends an email to that person.",
    audit: ["invite.created", "org.invite.created"],
    errors: [
      NO_EMAIL,
      { status: 409, code: "exists", why: "They have an account or an invitation already." },
    ],
    example: { email: "sam@example.com", accessLevel: "staff" },
  }),
  change({
    name: "invites_resend",
    path: "/invites/:id/resend",
    route: "POST /api/admin/invites/:id/resend",
    category,
    kind: "write",
    summary: "Send an invitation again",
    description:
      "Sends a new email with a new link and a fresh end date. The old link stops working.",
    when: "they lost it or it ran out.",
    not: "a wrong address. Take it back and invite the right one.",
    input: ID,
    tables: ["invite", "email_log"],
    effects: "Replaces the link and sends an email.",
    audit: ["invite.resent"],
    errors: [GONE, NO_EMAIL],
  }),
  change({
    name: "invites_revoke",
    path: "/invites/:id/revoke",
    route: "POST /api/admin/invites/:id/revoke",
    category,
    kind: "destructive",
    summary: "Take an invitation back",
    description: "Its link stops working at once. They are not told.",
    when: "it went to the wrong person or is not needed.",
    not: "somebody who joined. See admin_users_disable.",
    input: ID,
    tables: ["invite"],
    effects: "Marks it as taken back.",
    audit: ["invite.revoked"],
    errors: [GONE],
  }),
  change({
    name: "invites_restore",
    path: "/invites/:id/restore",
    route: "POST /api/admin/invites/:id/restore",
    category,
    kind: "write",
    summary: "Undo taking an invitation back",
    description: "The same link works again, if it was taken back a short while ago.",
    when: "you took back the wrong one.",
    not: "one that ran out. Send it again.",
    input: ID,
    tables: ["invite"],
    effects: "Makes it usable again.",
    audit: ["invite.restored"],
    errors: [GONE],
  }),
  change({
    name: "invites_bulk_check",
    path: "/invites/bulk/check",
    route: "POST /api/admin/invites/bulk",
    category,
    kind: "write",
    idempotent: true,
    summary: "Check a list before inviting",
    description: "Reads up to 100 people and says which can be invited. Nothing is saved or sent.",
    when: "you have a list. Always do this before invites_bulk_send.",
    not: "sending. This only looks.",
    input: {
      text: q.text(
        "One person a line: address, then name, role and organisation if you like.",
        20_000,
      ),
      organisationId: q.maybe("The organisation for lines that name none."),
      role: q.maybe("The role for lines that name none.", 20),
      accessLevel: q.maybe(LEVEL, 20),
    },
    output: {
      ready: f.num("How many can be sent."),
      atOnce: f.num("The most invites_bulk_send takes."),
      warning: f.textOr("If today's email limit may be passed."),
      rows: z
        .array(
          z.object({
            email: f.text("Who."),
            name: f.textOr("Their name."),
            role: f.textOr("What they would get."),
            organisationId: f.textOr("Where."),
            problem: f.textOr("Why they cannot be invited."),
          }),
        )
        .describe("Each person, ready to pass on."),
    },
    pick: (d) => d,
    tables: ["user", "invite", "organisation", "email_log"],
    rows: "What matches the addresses in the list",
    effects: "None. It looks and changes nothing.",
    audit: [],
    example: { text: "sam@example.com, Sam Example", accessLevel: "staff" },
  }),
  change({
    name: "invites_bulk_send",
    path: "/invites/bulk/send",
    route: "POST /api/admin/invites/bulk",
    category,
    kind: "destructive",
    summary: "Invite up to ten people",
    description:
      "Sends invitations one after another, each by the same rules as a single one. Use rows from invites_bulk_check.",
    when: "you checked a list and the rows are right.",
    not: "unchecked lists. These emails cannot be called back.",
    input: {
      rows: z
        .array(
          z.object({
            email: z.email().max(254).describe("Who."),
            name: q.maybe("Their name.", 100),
            role: q.maybe("Role there, or access level for staff.", 20),
            organisationId: q.maybe("Where."),
          }),
        )
        .min(1)
        .max(10)
        .describe("The people."),
      ...work,
    },
    body: (i) => ({ ...i, confirm: true }),
    output: {
      results: z
        .array(
          z.object({ email: f.text("Who."), problem: f.textOr("Why it did not go. Null: sent.") }),
        )
        .describe("How each went."),
    },
    pick: (d) => d,
    tables: ["invite", "invite_role", "email_log"],
    effects: "Adds the invitations and sends an email to each person.",
    audit: ["invite.created", "org.invite.created"],
    errors: [NO_EMAIL],
    example: { rows: [{ email: "sam@example.com", role: "staff" }] },
  }),
  ...(["resend", "revoke"] as const).map((action) =>
    change({
      name: `invites_${action}_all`,
      path: `/invites/${action}-all`,
      route: `POST /api/admin/invites/${action}-all`,
      category,
      kind: "destructive",
      summary:
        action === "resend"
          ? "Send expired invitations again"
          : "Take back an organisation's invitations",
      description:
        action === "resend"
          ? "Sends up to ten that ran out again. Repeat until left is 0."
          : "Takes back up to ten that are waiting. Repeat until left is 0.",
      when:
        action === "resend"
          ? "a whole group missed theirs."
          : "an organisation will not be joining.",
      not: "a single one.",
      input: {
        organisationId:
          action === "revoke"
            ? q.text("The organisation, or staff for LifeSmart's own.", 200)
            : q.maybe("Only this organisation's. Send staff for LifeSmart's own."),
        skip: q.ids("Ids that failed before.", 1000).optional(),
      },
      output: swept,
      pick: (d) => d,
      tables: ["invite", ...(action === "resend" ? ["email_log"] : [])],
      rows: "Ten at a time",
      effects:
        action === "resend" ? "Replaces the links and sends emails." : "Marks them as taken back.",
      audit: [action === "resend" ? "invite.resent" : "invite.revoked"],
    }),
  ),
  list({
    name: "invites_templates_list",
    path: "/invites/templates",
    category,
    summary: "Saved invitations",
    description: "Settings saved to fill in an invitation faster, by name.",
    when: "you invite the same sort of person often.",
    not: "the words of the email itself. See site_emails_list.",
    columns: {
      id: ["t.id", f.text("The template.")],
      name: ["t.name", f.text("Its name.")],
      organisationId: ["t.organisation_id", f.textOr("The organisation it is for.")],
      orgRole: ["t.org_role", f.textOr("The role there.")],
      accessLevel: ["t.access_level", f.textOr("The level, for staff.")],
      jobTitle: ["t.job_title", f.textOr("The job.")],
      employeeType: ["t.employee_type", f.textOr("How they work.")],
      message: ["t.message", f.textOr("The words added.")],
      days: ["t.valid_days", f.numOr("Days it can be used for.")],
    },
    from: "invite_template t",
    tables: ["invite_template"],
    order: { by: "t.name", type: "text" },
    key: "t.id",
    covers: ["GET /api/admin/invites/templates"],
  }),
  change({
    name: "invites_templates_save",
    path: "/invites/templates",
    route: "POST /api/admin/invites/templates",
    category,
    kind: "write",
    summary: "Save an invitation's settings",
    description: "Keeps settings under a name for next time.",
    when: "you will invite more like this.",
    not: "sending anything.",
    input: {
      name: q.text("Its name.", 60),
      organisationId: q.maybe("The organisation it is for."),
      role: q.pick("The role there.", ["owner", "admin", "member"]).optional(),
      accessLevel: q.maybe(LEVEL, 20),
      ...work,
    },
    tables: ["invite_template"],
    effects: "Adds the template.",
    audit: ["invite.template.saved"],
    example: { name: "New intern", accessLevel: "intern" },
  }),
  change({
    name: "invites_templates_remove",
    path: "/invites/templates/:id/remove",
    route: "POST /api/admin/invites/templates/:id/remove",
    category,
    kind: "destructive",
    summary: "Remove a saved invitation",
    description: "Deletes the saved settings. Invitations made with it stay.",
    when: "it is out of date.",
    not: "taking back invitations.",
    input: { id: q.id("From invites_templates_list.") },
    tables: ["invite_template"],
    effects: "Deletes the template.",
    audit: ["invite.template.removed"],
  }),
  list({
    name: "invites_links_list",
    path: "/invites/links",
    category,
    summary: "Joining links",
    description:
      "Links that let several people join an organisation, with how often each was used.",
    when: "you want to know who made one, or whether it still works.",
    not: "the link itself. It is shown once, when it is made.",
    input: { organisationId: q.maybe("Only this organisation's.") },
    columns: {
      id: ["l.id", f.text("The link.")],
      label: ["l.label", f.textOr("What it is for.")],
      organisationId: ["l.organisation_id", f.text("Where it leads.")],
      uses: ["l.uses", f.num("How many joined.")],
      maxUses: ["l.max_uses", f.num("How many can.")],
      expiresAt: ["l.expires_at", f.time("When it stops.")],
      revokedAt: ["l.revoked_at", f.timeOr("When it was turned off.")],
      createdBy: ["l.created_by", f.textOr("Who made it.")],
      createdAt: ["l.created_at", f.time("When.")],
    },
    from: "invite_link l",
    tables: ["invite_link"],
    where: (i, p) => [i.organisationId && `l.organisation_id = ${p(i.organisationId)}`],
    order: { by: "l.created_at", type: "timestamptz" },
    key: "l.id",
    omits: "The address. Only a hash of it is kept.",
    covers: ["GET /api/admin/invites/links"],
  }),
  change({
    name: "invites_links_revoke",
    path: "/invites/links/:id/revoke",
    route: "POST /api/admin/invites/links/:id/revoke",
    category,
    kind: "destructive",
    summary: "Turn a joining link off",
    description: "Nobody else can join with it. People who did stay.",
    when: "it was shared too widely.",
    not: "removing people who used it.",
    input: { id: q.id("From invites_links_list.") },
    tables: ["invite_link"],
    effects: "Turns the link off.",
    audit: ["invite.link.revoked"],
  }),
];
