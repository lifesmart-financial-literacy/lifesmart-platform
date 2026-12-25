import {
  ActionButton,
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  Form,
  Pager,
  Person,
  Select,
  Tabs,
  TextArea,
  Time,
  withParams,
} from "../../../ui/kit";
import { type AdminBase, AdminPage } from "../frame";
import { EMPLOYEE_TYPE_OPTIONS } from "../../../staff";
import type { InviteLink } from "../../../invites/links";
import { type Level, type Role, levelOptions } from "./shared";
import { MAX_DAYS, MAX_NOTE } from "../../../invites/note";
import { plural, ukDate } from "../../../ui/format";
import { exactTimeUk, statusLabel } from "../../../labels";

// ---- Invites

export interface AdminInvite {
  id: string;
  email: string;
  name: string | null;
  jobTitle: string | null;
  roleIds: string[];
  organisationId: string | null;
  orgRole: string | null;
  status: string;
  sentAt: string;
  expiresAt: string;
}
export interface InviteTemplate {
  id: string;
  name: string;
  organisationId: string | null;
  organisation: string | null;
  role: string | null;
  accessLevel: string | null;
  jobTitle: string | null;
  employeeType: string | null;
  message: string | null;
  days: number | null;
}
export type InviteCounts = Record<"pending" | "accepted" | "expired" | "revoked", number>;
export type { InviteLink };

export const INVITE_TABS = ["one", "several", "links", "templates"] as const;
type Tab = (typeof INVITE_TABS)[number];
type Org = { id: string; name: string };

const ORG_ROLES = [
  { value: "member", label: "Member" },
  { value: "admin", label: "Admin" },
  { value: "owner", label: "Owner" },
];
const STATUSES = ["pending", "accepted", "expired", "revoked"] as const;

interface Props extends AdminBase {
  tab: Tab;
  invites: AdminInvite[];
  counts: InviteCounts;
  next: string | null;
  levels: Level[];
  roles: Role[];
  orgs: Org[];
  templates: InviteTemplate[];
  links: InviteLink[];
}

export function invitesPage(p: Props) {
  const { viewer } = p;
  const staff = viewer.can("accounts.invites.send");
  const orgs = viewer.can("accounts.orgs.members") && p.orgs.length > 0;
  const send = staff || orgs;
  const tab = send ? p.tab : "one";
  const at = (id: Tab) => (id === "one" ? "/admin/invites" : `/admin/invites?tab=${id}`);
  return (
    <AdminPage
      {...p}
      title="Invitations"
      intro="People asked to join LifeSmart or an organisation."
    >
      {send ? (
        <Tabs
          label="Ways to invite"
          items={[
            { href: at("one"), label: "One person", current: tab === "one" },
            { href: at("several"), label: "Several people", current: tab === "several" },
            ...(orgs ? [{ href: at("links"), label: "Links", current: tab === "links" }] : []),
            { href: at("templates"), label: "Templates", current: tab === "templates" },
          ]}
        />
      ) : null}
      {tab === "links" && orgs ? <Links {...p} /> : null}
      {tab === "templates" ? <Templates {...p} staff={staff} /> : null}
      {tab === "several" ? <Several {...p} staff={staff} /> : null}
      {tab === "one" ? (
        <>
          {send ? <One {...p} staff={staff} /> : null}
          <Sent {...p} />
        </>
      ) : null}
    </AdminPage>
  );
}

/** The fields one invitation and a whole list share. A template fills them in. */
function Details({ levels, orgs, staff, viewer, from }: DetailsProps) {
  const joinsOrg = Boolean(from?.organisationId) || !staff;
  const places = [
    ...(staff ? [{ value: "", label: "LifeSmart staff" }] : []),
    ...(viewer.can("accounts.orgs.members") ? orgs : []).map((o) => ({
      value: o.id,
      label: o.name,
    })),
  ];
  return (
    <>
      <div class="grid-2" data-joining>
        <Select
          name="organisationId"
          label="Joining"
          value={from?.organisationId ?? places[0]?.value}
          options={places}
        />
        <div data-joins="organisation" hidden={!joinsOrg}>
          <Select
            name="role"
            label="Role there"
            value={from?.role ?? "member"}
            options={ORG_ROLES}
          />
        </div>
        <div data-joins="staff" hidden={joinsOrg}>
          <Select
            name="accessLevel"
            label="Access level"
            value={from ? (from.accessLevel ?? "") : "staff"}
            options={levelOptions(levels, "Decide later")}
          />
        </div>
        <div data-joins="staff" hidden={joinsOrg}>
          <Field
            name="jobTitle"
            label="Job title"
            optional
            maxlength={100}
            value={from?.jobTitle}
          />
        </div>
        <div data-joins="staff" hidden={joinsOrg}>
          <Select
            name="employeeType"
            label="Type"
            value={from?.employeeType ?? ""}
            options={[{ value: "", label: "Not set" }, ...EMPLOYEE_TYPE_OPTIONS]}
          />
        </div>
        <Field
          name="days"
          type="number"
          label="Days the link works"
          optional
          hint="Empty uses the usual length."
          value={from?.days}
          attrs={{ min: 1, max: MAX_DAYS }}
        />
      </div>
      <TextArea
        name="message"
        label="Message"
        optional
        maxlength={MAX_NOTE}
        hint="Added to the email, with your name."
        value={from?.message}
      />
    </>
  );
}
type DetailsProps = Pick<Props, "levels" | "orgs" | "viewer"> & {
  staff: boolean;
  from?: InviteTemplate;
};

/** Templates to start from, as links, so a page with one filled in can be shared and reloaded. */
function StartFrom({ url, templates }: Pick<Props, "url" | "templates">) {
  if (!templates.length) return null;
  const now = url.searchParams.get("template");
  return (
    <nav class="cluster" aria-label="Start from a template">
      <span class="hint">Start from</span>
      {templates.map((t) => (
        <Button
          size="sm"
          href={withParams(url, { template: t.id === now ? null : t.id })}
          attrs={t.id === now ? { "aria-current": "true" } : undefined}
        >
          {t.name}
        </Button>
      ))}
    </nav>
  );
}
const chosen = ({ url, templates }: Pick<Props, "url" | "templates">) =>
  templates.find((t) => t.id === url.searchParams.get("template"));

function One(p: Props & { staff: boolean }) {
  return (
    <Card
      id="invite"
      title="Invite someone"
      text="They get an email with a link to make their account."
    >
      <StartFrom {...p} />
      <Form action="/api/admin/invites" done="Invitation sent.">
        <div class="grid-2">
          <Field name="email" type="email" label="Email" required autocomplete="off" />
          <Field name="name" label="Name" optional maxlength={100} autocomplete="off" />
        </div>
        <Details {...p} from={chosen(p)} />
        <div class="form-actions">
          <Button variant="primary" type="submit">
            Send invitation
          </Button>
        </div>
      </Form>
    </Card>
  );
}

function Several(p: Props & { staff: boolean }) {
  return (
    <Card
      id="several"
      title="Invite several people"
      text="Up to 100 at a time. Nothing is sent until you have seen the list."
    >
      <StartFrom {...p} />
      <form class="form" method="post" novalidate data-invite-list>
        <div class="note note-danger" role="alert" data-form-error hidden>
          <div />
        </div>
        <TextArea
          name="text"
          label="People"
          required
          maxlength={30000}
          hint="One address a line, or with commas between. To add a name: Sam Reed, sam@school.org.uk"
          attrs={{ rows: 6, spellcheck: "false", autocapitalize: "off" }}
        />
        <div class="field">
          <label for="f-file">Or choose a CSV file</label>
          <input
            class="input"
            id="f-file"
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            aria-describedby="f-file-hint"
            data-list-file
          />
          <p class="hint" id="f-file-hint">
            Name the columns email, name, role and organisation. Only email is needed. Empty cells
            use the choices below.
          </p>
        </div>
        <Details {...p} from={chosen(p)} />
        <div class="form-actions">
          <Button variant="primary" type="submit">
            Check the list
          </Button>
        </div>
      </form>
      <div class="stack" data-list-result tabindex={-1} hidden />
    </Card>
  );
}

function Templates(p: Props & { staff: boolean }) {
  const levelName = new Map(p.levels.map((l) => [l.id, l.name]));
  return (
    <>
      <Card
        id="template"
        title="New template"
        text="Fills in the invitation form. Using the same name again replaces the old one."
      >
        <Form action="/api/admin/invites/templates" done="Template saved.">
          <Field
            name="name"
            label="Template name"
            required
            maxlength={60}
            placeholder="New teacher"
          />
          <Details {...p} />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Save template
            </Button>
          </div>
        </Form>
      </Card>
      <Card flush>
        <DataTable
          caption="Templates"
          url={p.url}
          rows={p.templates}
          empty={
            <EmptyState
              icon="mail"
              title="No templates yet"
              text="Save one for the people you invite most often, such as New teacher or Intern."
            />
          }
          columns={[
            { key: "name", label: "Name", render: (t) => <strong>{t.name}</strong> },
            {
              key: "joining",
              label: "Joining",
              render: (t) =>
                [
                  t.organisation ?? "LifeSmart staff",
                  t.role ? statusLabel(t.role) : t.accessLevel && levelName.get(t.accessLevel),
                ]
                  .filter(Boolean)
                  .join(", "),
            },
            {
              key: "do",
              label: "",
              end: true,
              render: (t) => (
                <span class="cluster">
                  <Button size="sm" href={`/admin/invites?template=${t.id}`}>
                    Use
                  </Button>
                  <ActionButton
                    size="sm"
                    variant="danger"
                    action={`/api/admin/invites/templates/${t.id}/remove`}
                    done="Template removed."
                    label={`Remove the template ${t.name}`}
                    confirm={{
                      title: `Remove ${t.name}?`,
                      body: "Invitations already sent stay as they are.",
                      button: "Remove",
                      danger: true,
                    }}
                  >
                    Remove
                  </ActionButton>
                </span>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}

const LINK_STATUS = {
  active: ["ok", "On"],
  used: ["neutral", "Used up"],
  expired: ["neutral", "Expired"],
  revoked: ["neutral", "Turned off"],
} as const;

function Links(p: Props) {
  return (
    <>
      <Card
        id="link"
        title="New link"
        text="For a room full of people. Show the code or share the link, and everyone who types their email gets their own invitation to join as a member."
      >
        <Form
          action="/api/admin/invites/links"
          done="Link made."
          attrs={{ "data-invite-link": true }}
        >
          <div class="grid-2">
            <Field
              name="label"
              label="What it is for"
              required
              maxlength={80}
              placeholder="Oakfield staff day"
            />
            <Select
              name="organisationId"
              label="Organisation"
              required
              options={[
                { value: "", label: "Choose one" },
                ...p.orgs.map((o) => ({ value: o.id, label: o.name })),
              ]}
            />
            <Field
              name="maxUses"
              type="number"
              label="Most people who can use it"
              required
              value={30}
              attrs={{ min: 1, max: 500 }}
            />
            <Field
              name="days"
              type="number"
              label="Days it works"
              required
              value={1}
              attrs={{ min: 1, max: 30 }}
            />
          </div>
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Make link
            </Button>
          </div>
        </Form>
      </Card>
      <Card flush>
        <DataTable
          caption="Links"
          url={p.url}
          rows={p.links}
          empty={
            <EmptyState
              icon="mail"
              title="No links yet"
              text="Make one before a school event, and show it on the screen."
            />
          }
          columns={[
            {
              key: "label",
              label: "What for",
              render: (l) => (
                <>
                  <strong>{l.label}</strong>
                  <br />
                  <small>{l.organisation}</small>
                </>
              ),
            },
            { key: "uses", label: "Used", render: (l) => `${l.uses} of ${l.maxUses}` },
            { key: "until", label: "Works until", render: (l) => exactTimeUk(l.expiresAt) },
            {
              key: "status",
              label: "Status",
              render: (l) => (
                <Badge tone={LINK_STATUS[l.status][0]}>{LINK_STATUS[l.status][1]}</Badge>
              ),
            },
            { key: "by", label: "Made by", render: (l) => l.by },
            {
              key: "do",
              label: "",
              end: true,
              render: (l) =>
                l.status === "active" ? (
                  <ActionButton
                    size="sm"
                    variant="danger"
                    action={`/api/admin/invites/links/${l.id}/revoke`}
                    done="Link turned off."
                    label={`Turn off the link ${l.label}`}
                    confirm={{
                      title: `Turn off ${l.label}?`,
                      body: "Nobody else can use it. Invitations it already sent still work.",
                      button: "Turn off",
                      danger: true,
                    }}
                  >
                    Turn off
                  </ActionButton>
                ) : null,
            },
          ]}
        />
      </Card>
      <Dialog
        id="invite-link-dialog"
        title="Your link is ready"
        text="Copy it or save the code now. We do not keep a copy, so make a new one if you lose it."
      >
        <img class="qr qr-large" alt="QR code for this link" data-link-qr />
        <div class="copy">
          <code data-link-url />
          <button class="btn btn-sm" type="button" data-copy="" aria-label="Copy the link">
            <span class="btn-label">Copy</span>
          </button>
        </div>
        <div class="form-actions">
          <Button variant="primary" attrs={{ "data-close": true }}>
            Done
          </Button>
        </div>
      </Dialog>
    </>
  );
}

function Sent(p: Props) {
  const { viewer, url } = p;
  const send = viewer.can("accounts.invites.send");
  const revoke = viewer.can("accounts.invites.revoke");
  const roleName = new Map(p.roles.map((r) => [r.id, r.name]));
  const orgName = new Map(p.orgs.map((o) => [o.id, o.name]));
  const q = url.searchParams.get("q");
  const status = url.searchParams.get("status");
  const org = url.searchParams.get("organisation") ?? "";
  const place = org === "staff" ? "LifeSmart staff" : orgName.get(org);
  const all = STATUSES.reduce((n, s) => n + p.counts[s], 0);
  const filtered = Boolean(q || status || org);
  const chip = (value: string | null, label: string, n: number) => (
    <Button
      size="sm"
      href={withParams(url, { status: value, cursor: null })}
      attrs={status === value ? { "aria-current": "true" } : undefined}
    >
      {label} {n}
    </Button>
  );
  return (
    <>
      <form class="toolbar" data-filter action="/admin/invites" method="get" role="search">
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <Field name="q" type="search" label="Search" value={q} class="field-search" />
        {p.orgs.length ? (
          <Select
            name="organisation"
            label="Joining"
            value={org}
            options={[
              { value: "", label: "Anywhere" },
              { value: "staff", label: "LifeSmart staff" },
              ...p.orgs.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />
        ) : null}
      </form>
      <nav class="cluster chips" aria-label="Invitation status">
        {chip(null, "All", all)}
        {STATUSES.map((s) => chip(s, statusLabel(s), p.counts[s]))}
      </nav>
      {/* These act on everyone the counts cover, so a search would make the numbers a lie. */}
      {!q && ((send && p.counts.expired > 0) || (revoke && place && p.counts.pending > 0)) ? (
        <div class="cluster chips">
          {send && p.counts.expired > 0 ? (
            <Button
              size="sm"
              icon="mail"
              attrs={{
                "data-sweep": "resend",
                "data-organisation": org,
                "data-title": `Send ${plural(p.counts.expired, "expired invitation")} again?`,
                "data-body": `Everyone${place ? ` invited to ${place}` : ""} whose link ran out gets a new one by email.`,
                "data-button": "Send again",
              }}
            >
              Resend all expired
            </Button>
          ) : null}
          {revoke && place && p.counts.pending > 0 ? (
            <Button
              size="sm"
              variant="danger"
              attrs={{
                "data-sweep": "revoke",
                "data-organisation": org,
                "data-title": `Cancel ${plural(p.counts.pending, "waiting invitation")}?`,
                "data-body": `Every unused link to join ${place} stops working.`,
                "data-button": "Cancel them all",
              }}
            >
              Cancel all waiting for {place}
            </Button>
          ) : null}
        </div>
      ) : null}
      <Card flush>
        <DataTable
          caption="Invitations"
          url={url}
          rows={p.invites}
          empty={
            <EmptyState
              icon="mail"
              title={filtered ? "No invitations match" : "No invitations yet"}
              text={filtered ? "Try another status or search." : "Anyone you invite appears here."}
            >
              {filtered ? (
                <Button href="/admin/invites">Clear filters</Button>
              ) : (
                <Button href="#invite">Invite someone</Button>
              )}
            </EmptyState>
          }
          columns={[
            {
              key: "who",
              label: "Who",
              render: (i) => <Person name={i.name} email={i.email} />,
            },
            {
              key: "roles",
              label: "Access",
              render: (i) =>
                i.organisationId
                  ? [
                      orgName.get(i.organisationId) ?? "An organisation",
                      statusLabel(i.orgRole ?? ""),
                    ]
                      .filter(Boolean)
                      .join(", ")
                  : i.roleIds.map((id) => roleName.get(id) ?? id).join(", ") || null,
            },
            {
              key: "status",
              label: "Status",
              render: (i) => (
                <Badge
                  tone={
                    i.status === "accepted" ? "ok" : i.status === "pending" ? "info" : "neutral"
                  }
                >
                  {statusLabel(i.status)}
                </Badge>
              ),
            },
            { key: "sent", label: "Sent", render: (i) => <Time at={i.sentAt} /> },
            { key: "until", label: "Works until", render: (i) => ukDate(i.expiresAt) },
            {
              key: "do",
              label: "",
              end: true,
              render: (i) =>
                i.status === "accepted" || i.status === "revoked" ? null : (
                  <span class="cluster">
                    {send ? (
                      <ActionButton
                        size="sm"
                        action={`/api/admin/invites/${i.id}/resend`}
                        done="Invitation sent again."
                        label={`Resend the invitation to ${i.email}`}
                      >
                        Resend
                      </ActionButton>
                    ) : null}
                    {revoke ? (
                      <ActionButton
                        size="sm"
                        variant="danger"
                        action={`/api/admin/invites/${i.id}/revoke`}
                        done="Invitation cancelled."
                        label={`Cancel the invitation to ${i.email}`}
                        confirm={{
                          title: "Cancel this invitation?",
                          body: `The link sent to ${i.email} stops working.`,
                          button: "Cancel invitation",
                          danger: true,
                        }}
                      >
                        Cancel
                      </ActionButton>
                    ) : null}
                  </span>
                ),
            },
          ]}
        />
      </Card>
      {p.next || url.searchParams.get("cursor") ? (
        <Pager
          summary={plural(p.invites.length, "invitation")}
          previous={url.searchParams.get("cursor") ? withParams(url, { cursor: null }) : null}
          next={p.next ? withParams(url, { cursor: p.next }) : null}
        />
      ) : null}
    </>
  );
}
