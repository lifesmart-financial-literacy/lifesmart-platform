/** One MCP token: its settings, permissions and request analytics. */
import { REQUEST_DAYS, type RequestOutcome, type TokenAnalytics } from "../../mcp/requests";
import { TOKEN_DAYS, type TokenRow } from "../../mcp/tokens";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  Facts,
  Field,
  Form,
  Note,
  Pager,
  Stats,
  Tabs,
  Time,
  withParams,
} from "../../ui/kit";
import { ukDate } from "../../ui/format";
import { type AdminBase, AdminPage, SecretDialog } from "./frame";
import { BarChart, BarList } from "./charts";
import { PermissionPicker, STATUS } from "./mcp";

const RESULTS = {
  ok: { label: "OK", tone: "ok" },
  error: { label: "Error", tone: "danger" },
  denied: { label: "Refused", tone: "warn" },
  rate_limit: { label: "Rate limited", tone: "warn" },
} as const satisfies Record<RequestOutcome, { label: string; tone: "ok" | "danger" | "warn" }>;

const percent = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : "0%";

const daysLeft = (expiresAt: string | null) => {
  if (!expiresAt) return null;
  const left = new Date(expiresAt).getTime() - Date.now();
  return left > 0 ? Math.ceil(left / 86_400_000) : 0;
};

/** One token: its settings, and what every request with it did. */
export function mcpTokenPage(
  p: AdminBase & { token: TokenRow; analytics: TokenAnalytics; origin: string },
) {
  const k = p.token;
  const a = p.analytics;
  const active = k.status === "active";
  const currentDays = daysLeft(k.expiresAt);
  const results = [
    { name: "OK", value: a.summary.ok },
    { name: "Errors", value: a.summary.errors },
    { name: "Refused", value: a.summary.denied },
    { name: "Rate limited", value: a.summary.rateLimited },
  ].filter((row) => row.value > 0);
  return (
    <AdminPage
      {...p}
      title={k.name}
      crumbs={[
        { href: "/admin/mcp?tab=tokens", label: "Tokens" },
        { href: `/admin/mcp/tokens/${k.id}`, label: k.name },
      ]}
      intro={
        <span class="cluster">
          <span>
            Starts {k.prefix}. {k.scopes.join(", ")}. Made {ukDate(k.createdAt)}.
            {k.permissions.length ? ` Limited to ${k.permissions.length} endpoints.` : ""}
          </span>
          <Badge tone={STATUS[k.status].tone}>{STATUS[k.status].label}</Badge>
        </span>
      }
      actions={
        <>
          {active && k.copyable ? (
            <ActionButton action={`/api/mcp/tokens/${k.id}/secret`} icon="key">
              Copy token
            </ActionButton>
          ) : null}
          {active ? (
            <ActionButton
              action={`/api/mcp/tokens/${k.id}/rotate`}
              confirm={{
                title: `Replace ${k.name}?`,
                body: "The old token stops working straight away, and you are shown a new one.",
                button: "Replace",
              }}
            >
              Replace
            </ActionButton>
          ) : null}
        </>
      }
    >
      {k.status === "revoked" ? (
        <Note>Revoked on {ukDate(k.revokedAt!)}. It cannot be used again.</Note>
      ) : null}
      {k.status === "expired" ? (
        <Note tone="warn">
          It stopped working on {ukDate(k.expiresAt!)}. Set a new expiration below to bring it back.
        </Note>
      ) : null}
      {active && !k.copyable ? (
        <Note tone="warn">
          This token was made before copies were kept. Replace it to get one you can copy.
        </Note>
      ) : null}
      <Tabs
        label="Request period"
        items={REQUEST_DAYS.map((days) => ({
          href: withParams(p.url, { days: String(days), page: null }),
          label: `${days} days`,
          current: days === a.days,
        }))}
      />
      <Stats
        items={[
          { label: `Requests in ${a.days} days`, value: a.summary.requests },
          { label: "Success rate", value: percent(a.summary.ok, a.summary.requests) },
          { label: "Average time", value: `${a.summary.averageMs} ms` },
          {
            label: "Last request",
            value: <Time at={k.lastRequestAt ?? k.lastUsedAt} />,
          },
        ]}
      />
      <div class="grid-2">
        <Card title="Requests each day" text={`Last ${a.days} days.`}>
          <BarChart
            label="Requests each day"
            unit={["request", "requests"]}
            bars={a.daily.map((day) => ({ at: day.day, value: day.total }))}
          />
        </Card>
        <Card title="Failed requests each day" text={`Errors, refused calls and rate limits.`}>
          <BarChart
            label="Failed requests each day"
            unit={["failed request", "failed requests"]}
            tone="danger"
            bars={a.daily.map((day) => ({ at: day.day, value: day.failed }))}
          />
        </Card>
      </div>
      <div class="grid-2">
        <Card title="Most used endpoints">
          <BarList
            label="Requests by endpoint"
            rows={a.endpoints}
            empty="No requests in this period."
          />
        </Card>
        <Card title="Results">
          <BarList label="Requests by result" rows={results} empty="No requests in this period." />
        </Card>
        <Card title="Request types">
          <BarList
            label="Requests by protocol and method"
            rows={a.methods}
            empty="No requests in this period."
          />
        </Card>
        <Card title="Token details">
          <Facts
            items={[
              ["Starts", k.prefix],
              ["Scopes", k.scopes.join(", ")],
              [
                "Endpoint limits",
                k.permissions.length ? `${k.permissions.length} chosen` : "All in those categories",
              ],
              ["Created", ukDate(k.createdAt)],
              ["Ends", k.expiresAt ? ukDate(k.expiresAt) : "Never"],
              ["Last request", <Time at={k.lastRequestAt ?? k.lastUsedAt} />],
              ["Addresses seen", String(a.summary.sources)],
            ]}
          />
        </Card>
      </div>
      {k.status !== "revoked" ? (
        <div class="grid-2">
          <Card title="Details">
            <Form action={`/api/mcp/tokens/${k.id}/settings`} done="Token saved." guard>
              <Field name="name" label="Name" required maxlength={60} value={k.name} />
              <PermissionPicker scopes={k.scopes} permissions={k.permissions} />
              <div class="form-actions">
                <Button variant="primary" type="submit">
                  Save details
                </Button>
              </div>
            </Form>
          </Card>
          <Card title="Expiration" text="Days from now. Leave it empty for no end.">
            <Form action={`/api/mcp/tokens/${k.id}/expiry`} done="Expiration saved.">
              <Field
                name="days"
                type="number"
                label="Days until it ends"
                optional
                value={currentDays && currentDays > 0 ? currentDays : undefined}
                attrs={{ min: 1, max: TOKEN_DAYS.max }}
                hint={
                  k.expiresAt
                    ? `Currently ends ${ukDate(k.expiresAt)}.`
                    : "It never ends at the moment."
                }
              />
              <div class="form-actions">
                <Button variant="primary" type="submit">
                  Save expiration
                </Button>
              </div>
            </Form>
          </Card>
        </div>
      ) : null}
      <Card
        title="Request history"
        text={`Every request in the last ${a.days} days, newest first. Kept for 30 days.`}
        flush
      >
        <DataTable
          caption="Requests"
          url={p.url}
          rows={a.requests}
          empty={
            <EmptyState
              icon="code"
              title="No requests yet"
              text="Calls made with this token appear here."
            />
          }
          columns={[
            { key: "at", label: "When", render: (r) => <Time at={r.at} /> },
            {
              key: "request",
              label: "Request",
              render: (r) => (
                <span class="cell-2">
                  <span>{r.endpoint ?? r.method}</span>
                  <small>
                    {r.protocol.toUpperCase()} {r.method}, {r.status}
                  </small>
                </span>
              ),
            },
            {
              key: "result",
              label: "Result",
              render: (r) => (
                <span class="cell-2">
                  <span>
                    <Badge tone={RESULTS[r.outcome].tone}>{RESULTS[r.outcome].label}</Badge>
                  </span>
                  {r.error ? <small>{r.error}</small> : null}
                </span>
              ),
            },
            { key: "took", label: "Took", render: (r) => `${r.durationMs} ms` },
            { key: "ip", label: "From", render: (r) => r.ip ?? "Not given" },
          ]}
        />
      </Card>
      {a.pages > 1 ? (
        <Pager
          summary={`Page ${a.page} of ${a.pages}`}
          previous={
            a.page > 1 ? withParams(p.url, { page: a.page > 2 ? String(a.page - 1) : null }) : null
          }
          next={a.page < a.pages ? withParams(p.url, { page: String(a.page + 1) }) : null}
        />
      ) : null}
      <Card title="Revoke or delete" danger>
        {active ? (
          <ActionButton
            variant="danger"
            action={`/api/mcp/tokens/${k.id}/revoke`}
            done="Token revoked."
            confirm={{
              title: `Revoke ${k.name}?`,
              body: "Anything using it stops working straight away. This cannot be undone.",
              button: "Revoke",
              danger: true,
            }}
          >
            Revoke token
          </ActionButton>
        ) : (
          <ActionButton
            variant="danger"
            action={`/api/mcp/tokens/${k.id}/delete`}
            done="Token deleted."
            confirm={{
              title: `Delete ${k.name}?`,
              body: "Its request history is deleted too. This cannot be undone.",
              button: "Delete",
              danger: true,
            }}
          >
            Delete token
          </ActionButton>
        )}
      </Card>
      <SecretDialog
        title="Copy your token"
        text="Paste it where the program reads it, then close this box."
      />
    </AdminPage>
  );
}
