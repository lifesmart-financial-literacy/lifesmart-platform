import { actionLabel, statusLabel, normalizeCode } from "../../labels";
import { TEMPLATE_NAMES } from "../../email-wording";
import { plural, ukDate } from "../../ui/format";
import type { Tone } from "../../ui/kit";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Form,
  Note,
  Pager,
  Row,
  Select,
  Stats,
  Tabs,
  TextArea,
  Time,
  withParams,
} from "../../ui/kit";
import { BarChart } from "./charts";
import type { AdminBase, SavedView } from "./frame";
import { AdminPage, ExportButton, SavedViews } from "./frame";
import type { AdminInvite, AuditEntry } from "./people";

/** What an entry is about, in words. A bare id means nothing to anyone, so those are left out. */
export function about(e: Pick<AuditEntry, "target" | "actorEmail"> & { detail?: unknown }) {
  const d = (e.detail ?? {}) as Record<string, unknown>;
  const named = [d.email, d.name, d.organisation, d.domain].find((v) => typeof v === "string");
  const target = e.target && !/^[\w-]{20,}$/.test(e.target) ? e.target : null;
  const what = target ?? named ?? null;
  return what === e.actorEmail ? null : (what as string | null);
}

export interface EmailRow {
  id: string;
  to: string;
  subject: string;
  template: string | null;
  status: string;
  error: string | null;
  inviteId: string | null;
  sentAt: string;
}
export interface HomeData {
  pendingInvites: AdminInvite[];
  bouncedEmails: EmailRow[];
  usersWithoutRoles: { id: string; email: string; name: string }[];
  supportOpen: number | null;
  usersTotal: number | null;
  audit: Pick<AuditEntry, "action" | "actorEmail" | "target" | "createdAt">[];
  late: string[];
}

export function adminHomePage(p: AdminBase & HomeData) {
  const { viewer } = p;
  const first = viewer.name.trim().split(/\s+/)[0];
  const calm =
    !p.pendingInvites.length &&
    !p.bouncedEmails.length &&
    !p.usersWithoutRoles.length &&
    !p.supportOpen &&
    !p.late.length;
  return (
    <AdminPage
      {...p}
      title={first ? `Hello, ${first}` : "Hello"}
      intro={calm ? "Nothing needs you right now." : "Here is what needs a look."}
      actions={
        viewer.can("accounts.invites.send") ? (
          <Button variant="primary" icon="plus" href="/admin/invites#invite">
            Invite someone
          </Button>
        ) : null
      }
    >
      {p.late.length ? (
        <Note tone="warn">
          {plural(p.late.length, "background job has", "background jobs have")} not run on time:{" "}
          {p.late.join(", ")}. <a href="/admin/system">Open System</a>
        </Note>
      ) : null}
      <Stats
        items={[
          ...(p.usersTotal === null
            ? []
            : [{ label: "People", value: p.usersTotal, href: "/admin/users" }]),
          ...(viewer.can("accounts.invites.view")
            ? [
                {
                  label: "Invitations waiting",
                  value: p.pendingInvites.length,
                  href: "/admin/invites",
                },
              ]
            : []),
          ...(p.supportOpen === null
            ? []
            : [{ label: "Open requests", value: p.supportOpen, href: "/admin/support" }]),
          ...(viewer.can("accounts.email_log.view")
            ? [
                {
                  label: "Emails not delivered",
                  value: p.bouncedEmails.length,
                  href: "/admin/emails?status=bounced",
                },
              ]
            : []),
        ]}
      />
      <div class="grid-2">
        {p.usersWithoutRoles.length ? (
          <Card title="No access level yet" text="They can sign in but see no staff tools.">
            <ul class="rows">
              {p.usersWithoutRoles.map((u) => (
                <Row
                  icon="user"
                  title={u.name || u.email}
                  text={u.name ? u.email : undefined}
                  href={`/admin/users/${u.id}?tab=access`}
                />
              ))}
            </ul>
          </Card>
        ) : null}
        {p.pendingInvites.length ? (
          <Card title="Waiting to join">
            <ul class="rows">
              {p.pendingInvites.map((i) => (
                <Row
                  icon="mail"
                  title={i.name || i.email}
                  text={`Expires ${ukDate(i.expiresAt)}`}
                  href={`/admin/invites?q=${encodeURIComponent(i.email)}`}
                />
              ))}
            </ul>
          </Card>
        ) : null}
        {p.bouncedEmails.length ? (
          <Card title="Emails that did not arrive">
            <ul class="rows">
              {p.bouncedEmails.map((e) => (
                <Row
                  icon="alert"
                  tone="warn"
                  title={e.to}
                  text={e.subject}
                  href={`/admin/emails?q=${encodeURIComponent(e.to)}`}
                >
                  <EmailStatus status={e.status} />
                </Row>
              ))}
            </ul>
          </Card>
        ) : null}
        {p.audit.length ? (
          <Card title="Latest changes">
            <ul class="rows">
              {p.audit.map((e) => (
                <Row
                  title={actionLabel(e.action)}
                  text={[e.actorEmail ?? "System", about(e)].filter(Boolean).join(", ")}
                >
                  <Time at={e.createdAt} />
                </Row>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </AdminPage>
  );
}

const TONES: Record<string, Tone> = {
  delivered: "ok",
  opened: "ok",
  clicked: "ok",
  bounced: "danger",
  complained: "danger",
  failed: "danger",
  suppressed: "warn",
  "delivery.delayed": "warn",
};
export const EmailStatus = ({ status }: { status: string }) => (
  <Badge tone={TONES[normalizeCode(status)] ?? "neutral"}>{statusLabel(status)}</Badge>
);

/** From and to, the same on every log. The day someone picks is included whole. */
const Dates = ({ url }: { url: URL }) => (
  <>
    <Field name="from" type="date" label="From" value={url.searchParams.get("from")} />
    <Field name="to" type="date" label="To" value={url.searchParams.get("to")} />
  </>
);

export function auditPage(
  p: AdminBase & {
    entries: AuditEntry[];
    nextCursor: string | null;
    views: SavedView[];
    retention: { auditRetentionDays: number; emailRetentionDays: number } | null;
  },
) {
  const q = p.url.searchParams;
  const filtered = ["q", "actor", "action", "target", "from", "to"].some((k) => q.get(k));
  return (
    <AdminPage
      {...p}
      title="Audit log"
      intro="Who did what, and when. Nothing here can be edited."
      actions={
        p.viewer.can("accounts.audit.export") ? (
          <ExportButton action="/api/admin/audit/export">Export</ExportButton>
        ) : null
      }
    >
      <form class="toolbar" data-filter action="/admin/audit" method="get" role="search">
        <Field name="q" type="search" label="Search" value={q.get("q")} class="field-search" />
        <Field name="actor" type="search" label="Done by" value={q.get("actor")} />
        <Dates url={p.url} />
        <SavedViews views={p.views} url={p.url} />
      </form>
      <Card flush>
        {p.entries.length ? (
          <ul class="rows log">
            {p.entries.map((e) => (
              <li>
                <details>
                  <summary class="row">
                    <span class="row-main">
                      <span class="strong">{actionLabel(e.action)}</span>
                      <small>
                        {[e.actorEmail ?? "System", about(e)].filter(Boolean).join(", ")}
                      </small>
                    </span>
                    <span class="row-end">
                      <Time at={e.createdAt} />
                    </span>
                  </summary>
                  <Details entry={e} url={p.url} />
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon="list"
            title={filtered ? "Nothing matches" : "Nothing recorded yet"}
            text={filtered ? "Try fewer filters or a wider range of dates." : undefined}
          >
            {filtered ? <Button href="/admin/audit">Clear filters</Button> : null}
          </EmptyState>
        )}
      </Card>
      <Pager
        summary={plural(p.entries.length, "entry", "entries")}
        previous={q.get("cursor") ? withParams(p.url, { cursor: null }) : null}
        next={p.nextCursor ? withParams(p.url, { cursor: p.nextCursor }) : null}
      />
      {p.retention && p.viewer.can("accounts.audit.export") ? (
        <Card title="How long records are kept">
          <Form action="/api/admin/logs/settings" done="Saved.">
            <div class="toolbar">
              <Field
                name="auditRetentionDays"
                type="number"
                label="Audit log, days"
                value={p.retention.auditRetentionDays}
                required
                attrs={{ min: 30, max: 3650 }}
              />
              <Field
                name="emailRetentionDays"
                type="number"
                label="Email log, days"
                value={p.retention.emailRetentionDays}
                required
                attrs={{ min: 30, max: 3650 }}
              />
              <Button type="submit">Save</Button>
            </div>
          </Form>
        </Card>
      ) : null}
    </AdminPage>
  );
}

const words = (key: string) =>
  key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^./, (ch) => ch.toUpperCase());
function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.map(show).join(", ") : "None";
  if (typeof value === "object") {
    return Object.entries(value)
      .map(([k, v]) => `${words(k)}: ${show(v)}`)
      .join("; ");
  }
  return String(value);
}

function Details({ entry, url }: { entry: AuditEntry; url: URL }) {
  const detail = entry.detail ?? {};
  const facts: [string, string][] = [
    ["When", new Date(entry.createdAt).toISOString()],
    ["Done by", entry.actorEmail ?? "System"],
    ["About", entry.target ?? "None"],
    ...Object.entries(detail).map(([k, v]): [string, string] => [words(k), show(v)]),
    ["Code", entry.action],
    ...(entry.ip ? [["IP address", entry.ip] as [string, string]] : []),
    ...(entry.requestId ? [["Request", entry.requestId] as [string, string]] : []),
  ];
  return (
    <div class="log-detail">
      <dl class="facts">
        {facts.map(([term, value]) => (
          <>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </>
        ))}
      </dl>
      <div class="cluster">
        <Button size="sm" href={withParams(url, { action: entry.action, cursor: null })}>
          More like this
        </Button>
        {entry.actorEmail ? (
          <Button size="sm" href={withParams(url, { actor: entry.actorEmail, cursor: null })}>
            More by this person
          </Button>
        ) : null}
        {typeof detail.userId === "string" ? (
          <Button size="sm" href={`/admin/users/${detail.userId}`}>
            Open person
          </Button>
        ) : null}
        {typeof detail.organisationId === "string" ? (
          <Button size="sm" href={`/admin/orgs/${detail.organisationId}`}>
            Open organisation
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export interface Delivery {
  suppressions: { email: string; reason: string; note: string | null; createdAt: string }[];
  days: { day: string; sent: number; bounced: number; complained: number }[];
  totals: { sent: number; delivered: number; bounced: number; complained: number };
}
const REASONS: Record<string, string> = {
  bounced: "It bounced",
  complained: "Marked as spam",
  manual: "Added by staff",
};
const share = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 1000) / 10}%` : "None sent";

export function emailsPage(
  p: AdminBase & {
    tab: "log" | "delivery";
    emails: EmailRow[];
    nextCursor: string | null;
    views: SavedView[];
    delivery: Delivery | null;
  },
) {
  const q = p.url.searchParams;
  const { viewer } = p;
  const refresh = viewer.can("accounts.email_log.refresh");
  const d = p.delivery;
  return (
    <AdminPage
      {...p}
      title="Email log"
      intro="Every email LifeSmart has sent, and whether it arrived."
      actions={
        p.tab === "log" ? (
          <>
            {viewer.can("accounts.email_log.export") ? (
              <ExportButton action="/api/admin/emails/export">Export</ExportButton>
            ) : null}
            {refresh ? (
              <ActionButton
                icon="swap"
                action={`/api/admin/emails/refresh${p.url.search}`}
                done="Statuses are up to date."
              >
                Check again
              </ActionButton>
            ) : null}
          </>
        ) : null
      }
    >
      <Tabs
        label="Email log"
        items={[
          { href: "/admin/emails", label: "Sent", current: p.tab === "log" },
          { href: "/admin/emails?tab=delivery", label: "Delivery", current: p.tab === "delivery" },
        ]}
      />
      {p.tab === "log" ? (
        <>
          <form class="toolbar" data-filter action="/admin/emails" method="get" role="search">
            <Field name="q" type="search" label="Search" value={q.get("q")} class="field-search" />
            <Select
              name="status"
              label="Status"
              value={q.get("status")}
              options={[
                { value: "", label: "Any status" },
                ...["sent", "delivered", "bounced", "complained", "failed", "suppressed"].map(
                  (s) => ({ value: s, label: statusLabel(s) }),
                ),
              ]}
            />
            <Dates url={p.url} />
            <SavedViews views={p.views} url={p.url} />
          </form>
          <Card flush>
            <DataTable
              caption="Emails sent"
              url={p.url}
              rows={p.emails}
              empty={
                <EmptyState
                  icon="mail"
                  title="No emails here"
                  text="Nothing matches, or none sent yet."
                >
                  <Button href="/admin/emails">Clear filters</Button>
                </EmptyState>
              }
              columns={[
                {
                  key: "to",
                  label: "To",
                  render: (e) => (
                    <span class="cell-2">
                      <strong>{e.to}</strong>
                      <small>{e.subject}</small>
                    </span>
                  ),
                },
                {
                  key: "kind",
                  label: "Kind",
                  render: (e) => TEMPLATE_NAMES[e.template ?? "other"] ?? "Other",
                },
                {
                  key: "status",
                  label: "Status",
                  render: (e) => (
                    <span class="cell-2">
                      <EmailStatus status={e.status} />
                      {e.error ? <small>{e.error}</small> : null}
                    </span>
                  ),
                },
                { key: "sent", label: "Sent", render: (e) => <Time at={e.sentAt} /> },
                {
                  key: "do",
                  label: "",
                  end: true,
                  render: (e) =>
                    e.inviteId && viewer.can("accounts.invites.send") ? (
                      <ActionButton
                        size="sm"
                        action={`/api/admin/emails/${e.id}/resend`}
                        done="Invitation sent again."
                        label={`Resend the invitation to ${e.to}`}
                      >
                        Resend
                      </ActionButton>
                    ) : null,
                },
              ]}
            />
          </Card>
          <Pager
            summary={plural(p.emails.length, "email")}
            previous={q.get("cursor") ? withParams(p.url, { cursor: null }) : null}
            next={p.nextCursor ? withParams(p.url, { cursor: p.nextCursor }) : null}
          />
        </>
      ) : d ? (
        <div class="stack-lg">
          <Stats
            items={[
              { label: "Sent in 30 days", value: d.totals.sent },
              { label: "Known to have arrived", value: share(d.totals.delivered, d.totals.sent) },
              { label: "Bounced", value: share(d.totals.bounced, d.totals.sent) },
              { label: "Marked as spam", value: share(d.totals.complained, d.totals.sent) },
            ]}
          />
          {d.totals.sent >= 20 && d.totals.bounced / d.totals.sent > 0.05 ? (
            <Note tone="warn">
              More than 1 in 20 emails bounce. Email providers may start to block LifeSmart, so fix
              or remove the addresses below before sending more.
            </Note>
          ) : null}
          <Card title="Did not arrive, by day" text="Bounced or marked as spam, last 30 days.">
            <BarChart
              label="Emails that did not arrive each day"
              unit={["email", "emails"]}
              bars={d.days.map((x) => ({ at: x.day, value: x.bounced + x.complained }))}
            />
          </Card>
          <Card
            title="Addresses we do not write to"
            text="Added when an email bounces for good or is marked as spam. Remove one once it is fixed."
          >
            {d.suppressions.length ? (
              <ul class="rows">
                {d.suppressions.map((s) => (
                  <Row
                    icon="mail"
                    title={s.email}
                    text={[REASONS[s.reason], ukDate(s.createdAt), s.note]
                      .filter(Boolean)
                      .join(", ")}
                  >
                    {refresh ? (
                      <ActionButton
                        size="sm"
                        action="/api/admin/suppressions"
                        payload={{ email: s.email, remove: true }}
                        done={`LifeSmart will write to ${s.email} again.`}
                        label={`Remove ${s.email}`}
                      >
                        Remove
                      </ActionButton>
                    ) : null}
                  </Row>
                ))}
              </ul>
            ) : (
              <p class="muted">None. Every address is fine.</p>
            )}
            {refresh ? (
              <Form action="/api/admin/suppressions" done="Address added.">
                <div class="toolbar">
                  <Field name="email" type="email" label="Stop writing to" required />
                  <Field name="note" label="Why" optional maxlength={200} />
                  <Button type="submit">Add address</Button>
                </div>
              </Form>
            ) : null}
          </Card>
        </div>
      ) : null}
    </AdminPage>
  );
}

export interface SupportRequest {
  id: string;
  userId: string | null;
  name: string | null;
  email: string;
  topic: string;
  message: string;
  context: Record<string, string | null | undefined> | null;
  status: string;
  createdAt: string;
  closedAt: string | null;
  closedBy: string | null;
}
export function supportPage(p: AdminBase & { requests: SupportRequest[]; status: string }) {
  return (
    <AdminPage {...p} title="Support requests" intro="Questions people send from the help page.">
      <Tabs
        label="Support requests"
        items={[
          { href: "/admin/support", label: "Open", current: p.status === "open" },
          { href: "/admin/support?status=closed", label: "Closed", current: p.status === "closed" },
        ]}
      />
      {p.requests.length ? (
        p.requests.map((r) => (
          <Card
            title={r.topic}
            text={
              <>
                {r.userId ? (
                  <a href={`/admin/users/${r.userId}`}>{r.name || r.email}</a>
                ) : (
                  r.name || r.email
                )}
                {r.context?.organisation ? `, ${r.context.organisation}` : null},{" "}
                <Time at={r.createdAt} />
              </>
            }
          >
            <p class="note-text">{r.message}</p>
            {r.context && Object.values(r.context).some(Boolean) ? (
              <details class="more">
                <summary>Technical details</summary>
                <dl class="facts">
                  {Object.entries(r.context)
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <>
                        <dt>{words(k)}</dt>
                        <dd>{v}</dd>
                      </>
                    ))}
                </dl>
              </details>
            ) : null}
            {r.status === "open" ? (
              <Form
                action={`/api/admin/support/${r.id}`}
                payload={{ status: "closed" }}
                done="Request closed."
              >
                <TextArea
                  name="reply"
                  id={`reply-${r.id}`}
                  label="Reply"
                  optional
                  maxlength={4000}
                  hint={`Sent to ${r.email}. Leave it empty to close without writing.`}
                />
                <div class="form-actions">
                  <Button
                    type="submit"
                    variant="primary"
                    label={`Send and close: ${r.topic}, ${r.email}`}
                  >
                    Send and close
                  </Button>
                </div>
              </Form>
            ) : (
              <div class="cluster">
                <span class="muted">
                  Closed by {r.closedBy ?? "staff"} <Time at={r.closedAt} />
                </span>
                <ActionButton
                  size="sm"
                  action={`/api/admin/support/${r.id}`}
                  payload={{ status: "open" }}
                  done="Request is open again."
                >
                  Open again
                </ActionButton>
              </div>
            )}
          </Card>
        ))
      ) : (
        <EmptyState
          icon="check"
          title={p.status === "open" ? "No open requests" : "Nothing closed yet"}
          text={p.status === "open" ? "Everyone has had an answer." : undefined}
        />
      )}
    </AdminPage>
  );
}

export interface DomainRow {
  domain: string;
  note: string | null;
  createdAt: string;
  organisation: { id: string; name: string } | null;
}
export function domainsPage(p: AdminBase & { domains: DomainRow[] }) {
  return (
    <AdminPage
      {...p}
      narrow
      title="Sign-up domains"
      intro="Anyone with one of these email domains can create an account without an invitation."
    >
      <Card title="Add a domain">
        <Form action="/api/admin/domains" done="Domain added.">
          <div class="toolbar">
            <Field name="domain" label="Domain" required placeholder="school.org.uk" />
            <Field name="note" label="Note" optional maxlength={200} />
            <Button type="submit" variant="primary">
              Add domain
            </Button>
          </div>
        </Form>
      </Card>
      <Card title="Allowed domains">
        {p.domains.length ? (
          <ul class="rows">
            {p.domains.map((d) => (
              <Row
                wrap
                icon="globe"
                title={d.domain}
                text={[d.organisation ? `Joins ${d.organisation.name}` : null, d.note]
                  .filter(Boolean)
                  .join(", ")}
              >
                <ActionButton
                  size="sm"
                  variant="danger"
                  action={`/api/admin/domains/${encodeURIComponent(d.domain)}/remove`}
                  done={`Removed ${d.domain}.`}
                  label={`Remove ${d.domain}`}
                  confirm={{
                    title: `Remove ${d.domain}?`,
                    body: "New people with this domain will need an invitation. Existing accounts keep working.",
                    button: "Remove",
                    danger: true,
                  }}
                >
                  Remove
                </ActionButton>
              </Row>
            ))}
          </ul>
        ) : (
          <EmptyState icon="globe" title="None yet" text="Everyone needs an invitation for now." />
        )}
      </Card>
    </AdminPage>
  );
}
