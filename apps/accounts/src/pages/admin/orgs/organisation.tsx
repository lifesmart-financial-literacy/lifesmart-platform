import { BillingTab, type OrgBilling } from "../billing";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  Choices,
  CopyText,
  DataTable,
  Dialog,
  EmptyState,
  Facts,
  Field,
  Form,
  Menu,
  MenuItem,
  Note,
  Person,
  Row,
  Select,
  Stats,
  Tabs,
  Time,
  type Tone,
} from "../../../ui/kit";
import { type AdminBase, AdminPage, NotesCard, type Records } from "../frame";
import type { AuditEntry } from "../people";
import {
  COUNTRIES,
  KINDS,
  KIND_LABELS,
  type OrgFull,
  type OrgRow,
  POLICIES,
  ROLES,
  StatusBadge,
  TOOL_STATUS,
  type Tool,
} from "./shared";
import { ContactFields, TRUST_LABELS, ruleFacts } from "../../org";
import { ORG_ROLE_LABELS } from "../../../ui/layout";
import type { OrgSecurity } from "../../../orgs/security";
import type { Portal } from "../../../orgs/portal";
import { actionLabel } from "../../../labels";
import { plural, ukDate } from "../../../ui/format";
import { txtValue } from "../../../orgs/domains";

export const ORG_TABS = [
  "people",
  "domains",
  "tools",
  "billing",
  "settings",
  "history",
  "notes",
] as const;

export type OrgTab = (typeof ORG_TABS)[number];

const TAB_LABELS: Record<OrgTab, string> = {
  people: "People",
  domains: "Domains",
  tools: "Tools",
  billing: "Billing",
  settings: "Settings",
  history: "History",
  notes: "Notes",
};

type May = { manage: boolean; members: boolean; tools: boolean };

type OrgProps = { org: OrgFull; base: string; may: May };

export function orgPage(
  p: AdminBase & {
    org: OrgFull;
    tab: OrgTab;
    tools: Tool[];
    orgs: OrgRow[];
    audit: AuditEntry[];
    records: Records;
    supporting: boolean;
    seats: { toolId: string; used: number }[];
    contacts: Portal["settings"]["contacts"];
    security: OrgSecurity;
    trustAccess: string;
    accountManager: string | null;
    billing: OrgBilling | null;
  },
) {
  const { org, viewer, tab } = p;
  const base = `/api/admin/orgs/${org.id}`;
  const internal = org.kind === "internal";
  const may: May = {
    manage: viewer.can("accounts.orgs.manage") && !internal,
    members: viewer.can("accounts.orgs.members"),
    tools: viewer.can("accounts.orgs.entitlements") && !internal,
  };
  const maySupport = viewer.can("accounts.orgs.support") && !internal;
  const parent = p.orgs.find((o) => o.id === org.parentId);
  return (
    <AdminPage
      {...p}
      title={org.name}
      crumbs={[{ href: "/admin/orgs", label: "Organisations" }]}
      intro={
        <span class="cluster">
          {KIND_LABELS[org.kind] ?? org.kind}
          <StatusBadge status={org.status} />
          {parent ? (
            <span>
              Part of <a href={`/admin/orgs/${parent.id}`}>{parent.name}</a>
            </span>
          ) : null}
        </span>
      }
      actions={
        <>
          {maySupport && !p.supporting && org.status === "active" ? (
            <Button icon="help" opens="open-support">
              Open support session
            </Button>
          ) : null}
          {may.manage ? (
            <Menu label={`Actions for ${org.name}`}>
              {org.status === "active" ? (
                <MenuItem
                  icon="close"
                  danger
                  action={`${base}/suspend`}
                  done="Organisation suspended."
                  confirm={{
                    title: `Suspend ${org.name}?`,
                    body: `${plural(org.members.length, "person loses", "people lose")} access to its tools until you turn it back on. Nothing is deleted.`,
                    button: "Suspend",
                    danger: true,
                  }}
                >
                  Suspend
                </MenuItem>
              ) : (
                <MenuItem icon="check" action={`${base}/activate`} done="Organisation is active.">
                  Reactivate
                </MenuItem>
              )}
            </Menu>
          ) : null}
        </>
      }
    >
      {p.supporting ? (
        <Note tone="warn">
          Your support session for {org.name} is open, so its tools open as they do for its admins.{" "}
          <ActionButton
            size="sm"
            action="/api/admin/orgs/support/close"
            done="Support session closed."
          >
            Close session
          </ActionButton>
        </Note>
      ) : null}
      <Stats
        items={[
          { label: "People", value: org.members.length },
          { label: "Waiting to join", value: org.invites.length },
          {
            label: "Tools on",
            value: org.entitlements.filter((e) => e.status !== "paused").length,
          },
          { label: "Domains", value: org.domains.length },
        ]}
      />
      <Tabs
        label={`About ${org.name}`}
        items={ORG_TABS.map((t) => ({
          href: `/admin/orgs/${org.id}${t === "people" ? "" : `?tab=${t}`}`,
          label: TAB_LABELS[t],
          current: t === tab,
        }))}
      />
      {tab === "people" ? <People org={org} base={base} may={may} url={p.url} /> : null}
      {tab === "domains" ? <Domains org={org} base={base} may={may} /> : null}
      {tab === "tools" ? (
        <Tools org={org} base={base} may={may} tools={p.tools} seats={p.seats} />
      ) : null}
      {tab === "billing" && p.billing ? (
        <BillingTab billing={p.billing} base={base} name={org.name} change={may.tools} />
      ) : null}
      {tab === "settings" ? (
        <div class="stack-lg">
          <Settings org={org} base={base} may={may} orgs={p.orgs} />
          {internal ? null : (
            <>
              <Card title="Contacts">
                {may.manage ? (
                  <Form action={`${base}/contacts`} done="Contacts saved." guard>
                    <Field
                      name="accountManager"
                      type="email"
                      label="Account manager at LifeSmart"
                      optional
                      value={p.accountManager}
                      hint="Gets this organisation's requests. Every admin does when nobody is set."
                    />
                    <ContactFields contacts={p.contacts} />
                    {org.parentId ? (
                      <Choices
                        name="trustAccess"
                        legend="What its trust can do here"
                        value={p.trustAccess}
                        options={Object.entries(TRUST_LABELS).map(([value, label]) => ({
                          value,
                          label,
                        }))}
                      />
                    ) : null}
                    <div class="form-actions">
                      <Button variant="primary" type="submit">
                        Save contacts
                      </Button>
                    </div>
                  </Form>
                ) : (
                  <Facts items={[["Account manager", p.accountManager]]} />
                )}
              </Card>
              <Card
                title="Sign-in rules"
                text="Its owners set these in their own portal, so staff cannot loosen them."
              >
                <Facts items={ruleFacts(p.security)} />
              </Card>
            </>
          )}
        </div>
      ) : null}
      {tab === "history" ? (
        <Card title="History">
          {p.audit.length ? (
            <ul class="rows">
              {p.audit.map((e) => (
                <Row
                  title={actionLabel(e.action)}
                  text={[e.target, e.actorEmail ?? "Automatic"].filter(Boolean).join(", ")}
                >
                  <Time at={e.createdAt} />
                </Row>
              ))}
            </ul>
          ) : (
            <p class="muted">Nothing recorded yet.</p>
          )}
        </Card>
      ) : null}
      {tab === "notes" ? (
        <NotesCard
          kind="orgs"
          id={org.id}
          {...p.records}
          mayRemoveAny={viewer.permissions.includes("*")}
        />
      ) : null}
      {maySupport ? (
        <Dialog
          id="open-support"
          title="Open a support session"
          text={`For 8 hours you can open ${org.name}'s tools the way its admins do. You do not become a member, and it is recorded.`}
        >
          <Form action={`${base}/support`} payload={{ hours: 8 }} done="Support session open.">
            <Field name="reason" id="support-reason" label="Reason" required maxlength={200} />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Open session
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
    </AdminPage>
  );
}

function People({ org, base, may, url }: OrgProps & { url: URL }) {
  return (
    <div class="stack-lg">
      {may.members && org.kind !== "internal" ? (
        <Card title="Invite someone" text="They join once they accept." id="invite">
          <Form action={`${base}/invites`} done="Invitation sent.">
            <div class="toolbar">
              <Field name="email" type="email" label="Email" required autocomplete="off" />
              <Field name="name" label="Name" optional maxlength={100} autocomplete="off" />
              <Select name="role" label="Role" value="member" options={ROLES} />
              <Button variant="primary" type="submit">
                Invite
              </Button>
            </div>
          </Form>
        </Card>
      ) : null}
      {org.invites.length ? (
        <Card title="Waiting to join">
          <ul class="rows">
            {org.invites.map((i) => (
              <Row
                wrap
                icon="mail"
                title={i.name || i.email}
                text={`${i.name ? `${i.email}, ` : ""}${ORG_ROLE_LABELS[i.role] ?? i.role}. Expires ${ukDate(i.expiresAt)}`}
              >
                <ActionButton
                  size="sm"
                  action={`/api/admin/invites/${i.id}/resend`}
                  done="Invitation sent again."
                  label={`Resend the invitation to ${i.email}`}
                >
                  Resend
                </ActionButton>
                <ActionButton
                  size="sm"
                  variant="danger"
                  action={`/api/admin/invites/${i.id}/revoke`}
                  done="Invitation cancelled."
                  label={`Cancel the invitation to ${i.email}`}
                >
                  Cancel
                </ActionButton>
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      <Card flush title="People">
        <DataTable
          caption={`People in ${org.name}`}
          url={url}
          rows={org.members}
          empty={
            <EmptyState icon="users" title="No one here yet" text="Invite the first person.">
              <Button href="#invite">Invite someone</Button>
            </EmptyState>
          }
          columns={[
            {
              key: "who",
              label: "Name",
              render: (m) => (
                <Person name={m.name} email={m.email} href={`/admin/users/${m.userId}`} />
              ),
            },
            {
              key: "role",
              label: "Role",
              render: (m) =>
                may.members && org.kind !== "internal" ? (
                  <form
                    data-action={`${base}/members/${m.userId}`}
                    data-autosave="true"
                    data-done="Role changed."
                  >
                    <select
                      class="input input-sm"
                      name="role"
                      required
                      aria-label={`Role for ${m.name || m.email}`}
                    >
                      {ROLES.map((r) => (
                        <option value={r.value} selected={r.value === m.role}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </form>
                ) : (
                  (ORG_ROLE_LABELS[m.role] ?? m.role)
                ),
            },
            { key: "joined", label: "Joined", render: (m) => ukDate(m.createdAt) },
            {
              key: "do",
              label: "",
              end: true,
              render: (m) =>
                may.members && org.kind !== "internal" ? (
                  <ActionButton
                    size="sm"
                    variant="danger"
                    action={`${base}/members/${m.userId}`}
                    payload={{ remove: true }}
                    done={`Removed ${m.name || m.email}.`}
                    label={`Remove ${m.name || m.email}`}
                    confirm={{
                      title: `Remove ${m.name || m.email}?`,
                      body: `They lose access to ${org.name}'s tools. Their LifeSmart account stays.`,
                      button: "Remove",
                      danger: true,
                    }}
                  >
                    Remove
                  </ActionButton>
                ) : null,
            },
          ]}
        />
      </Card>
    </div>
  );
}

function Domains({ org, base, may }: OrgProps) {
  return (
    <Card
      title="Email domains"
      text={
        org.signupPolicy === "domain"
          ? "Anyone who signs up with a proven one joins once they confirm their email."
          : "Kept for reference. People still need an invitation to join."
      }
    >
      {org.domains.length ? (
        <ul class="rows">
          {org.domains.map((d) => (
            <Row wrap icon="globe" title={d.domain}>
              <Badge tone={d.verifiedAt ? "ok" : "warn"}>
                {d.verifiedAt
                  ? d.verifiedBy === "staff"
                    ? "Proven by staff"
                    : "Proven"
                  : "Not proven"}
              </Badge>
              {may.manage && !d.verifiedAt ? (
                <>
                  <Button
                    size="sm"
                    opens={`prove-${d.domain.replace(/\W/g, "-")}`}
                    label={`Prove ${d.domain}`}
                  >
                    Prove
                  </Button>
                  <Dialog
                    id={`prove-${d.domain.replace(/\W/g, "-")}`}
                    title={`Prove ${d.domain}`}
                    text="Its admins can do this themselves with a DNS record. Only do it for them if you checked another way."
                  >
                    <p>The TXT record they need:</p>
                    <CopyText value={txtValue(d.token ?? "")} label="the DNS record" />
                    <Form
                      action={`${base}/domains/${encodeURIComponent(d.domain)}/verify`}
                      done={`${d.domain} is proven.`}
                    >
                      <Field
                        name="reason"
                        id={`why-${d.domain.replace(/\W/g, "-")}`}
                        label="How you know it is theirs"
                        required
                        maxlength={300}
                      />
                      <div class="form-actions">
                        <Button variant="primary" type="submit">
                          Mark as proven
                        </Button>
                      </div>
                    </Form>
                  </Dialog>
                </>
              ) : null}
              {may.manage ? (
                <ActionButton
                  size="sm"
                  variant="danger"
                  action={`${base}/domains/${encodeURIComponent(d.domain)}/remove`}
                  done={`Removed ${d.domain}.`}
                  label={`Remove ${d.domain}`}
                >
                  Remove
                </ActionButton>
              ) : null}
            </Row>
          ))}
        </ul>
      ) : (
        <p class="muted">None yet.</p>
      )}
      {may.manage ? (
        <Form action={`${base}/domains`} done="Domain added.">
          <div class="toolbar">
            <Field name="domain" label="Add a domain" required placeholder="oakfield.sch.uk" />
            <Button type="submit">Add domain</Button>
          </div>
        </Form>
      ) : null}
    </Card>
  );
}

const TOOL_TONE: Record<string, Tone> = { active: "ok", trial: "info", paused: "neutral" };

const day = (iso: string | null) => iso?.slice(0, 10);

function Tools({
  org,
  base,
  may,
  tools,
  seats,
}: OrgProps & { tools: Tool[]; seats: { toolId: string; used: number }[] }) {
  const have = new Map(org.entitlements.map((e) => [e.toolId, e]));
  return (
    <div class="stack-lg">
      {tools.map((tool) => {
        const e = have.get(tool.id);
        const status = !e
          ? "Off"
          : e.endsAt && Date.parse(e.endsAt) < Date.now()
            ? "Ended"
            : (TOOL_STATUS.find((o) => o.value === e.status)?.label ?? e.status);
        const used = seats.find((s) => s.toolId === tool.id)?.used ?? 0;
        return (
          <Card
            title={tool.name}
            aside={<Badge tone={e ? TOOL_TONE[e.status] : "neutral"}>{status}</Badge>}
            text={
              e
                ? [
                    e.seats == null
                      ? "No seat limit"
                      : `${used} of ${plural(e.seats, "seat")} used`,
                    e.endsAt ? `ends ${ukDate(e.endsAt)}` : null,
                    e.billed ? "paid for by a subscription" : null,
                    e.restricted ? "shared with only some people" : null,
                  ]
                    .filter(Boolean)
                    .join(", ")
                : "People here cannot open it."
            }
          >
            {may.tools && e?.billed ? (
              <div class="form-actions">
                <Button
                  href={`/admin/orgs/${org.id}?tab=billing`}
                  label={`Change it under Billing: ${tool.name}`}
                >
                  Change it under Billing
                </Button>
              </div>
            ) : may.tools ? (
              <Form
                action={`${base}/entitlements`}
                payload={{ toolId: tool.id }}
                done={`${tool.name} saved.`}
              >
                <div class="toolbar">
                  <Select
                    name="status"
                    id={`${tool.id}-status`}
                    label="Status"
                    value={e?.status ?? "active"}
                    options={TOOL_STATUS}
                  />
                  <Field
                    name="seats"
                    id={`${tool.id}-seats`}
                    type="number"
                    label="Seats"
                    value={e?.seats}
                    placeholder="No limit"
                    attrs={{ min: 0 }}
                  />
                  <Field
                    name="startsAt"
                    id={`${tool.id}-starts`}
                    type="date"
                    label="Starts"
                    value={day(e?.startsAt ?? null)}
                  />
                  <Field
                    name="endsAt"
                    id={`${tool.id}-ends`}
                    type="date"
                    label="Ends"
                    value={day(e?.endsAt ?? null)}
                  />
                  <Field
                    name="graceDays"
                    id={`${tool.id}-grace`}
                    type="number"
                    label="Days it still works after"
                    value={e?.graceDays ?? 0}
                    attrs={{ min: 0, max: 90 }}
                  />
                </div>
                <div class="form-actions">
                  <Button type="submit" label={`${e ? "Save" : "Turn on"} ${tool.name}`}>
                    {e ? "Save" : "Turn on"}
                  </Button>
                  {e ? (
                    <ActionButton
                      variant="danger"
                      action={`${base}/entitlements/remove`}
                      payload={{ toolId: tool.id }}
                      done={`${tool.name} turned off.`}
                      label={`Turn off ${tool.name}`}
                      confirm={{
                        title: `Turn off ${tool.name}?`,
                        body: `${org.name} loses access straight away. Seats and dates are forgotten; pause it instead to keep them.`,
                        button: "Turn off",
                        danger: true,
                      }}
                    >
                      Turn off
                    </ActionButton>
                  ) : null}
                </div>
              </Form>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}

function Settings({ org, base, may, orgs }: OrgProps & { orgs: OrgRow[] }) {
  if (!may.manage) {
    return (
      <Card title="Settings">
        <Facts
          items={[
            ["Kind", KIND_LABELS[org.kind] ?? org.kind],
            ["Who can join", POLICIES.find((o) => o.value === org.signupPolicy)?.label],
            ["Country", org.country],
          ]}
        />
      </Card>
    );
  }
  return (
    <div class="stack-lg">
      <Card title="Settings">
        <Form action={base} done="Settings saved." guard>
          <Field name="name" label="Name" value={org.name} required maxlength={120} />
          <Choices name="kind" legend="Kind" value={org.kind} options={KINDS} />
          <Choices
            name="signupPolicy"
            legend="Who can join"
            value={org.signupPolicy}
            options={POLICIES}
          />
          <Select
            name="parentId"
            label="Part of"
            value={org.parentId}
            options={[
              { value: "", label: "Nothing, it stands alone" },
              ...orgs
                .filter((o) => o.kind === "trust" && o.id !== org.id)
                .map((o) => ({ value: o.id, label: o.name })),
            ]}
          />
          <Select
            name="country"
            label="Country"
            value={org.country}
            options={
              org.country && !COUNTRIES.some((o) => o.value === org.country)
                ? [...COUNTRIES, { value: org.country, label: org.country }]
                : COUNTRIES
            }
          />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Save settings
            </Button>
          </div>
        </Form>
      </Card>
      {org.children.length ? (
        <Card title="Schools in this trust">
          <ul class="rows">
            {org.children.map((o) => (
              <Row icon="building" title={o.name} href={`/admin/orgs/${o.id}`} />
            ))}
          </ul>
        </Card>
      ) : null}
      <Card title="Organisation id" text="For developers and exports.">
        <CopyText value={org.id} label="organisation id" />
      </Card>
    </div>
  );
}
