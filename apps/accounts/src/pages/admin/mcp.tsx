/**
 * The developer's own pages: every endpoint of the MCP server, and the tokens that open it.
 *
 * Drawn from the registry, so an endpoint is on this page the moment it exists. Nobody but the
 * developer is sent any of it; src/routes/admin-pages.tsx answers 404 to everybody else.
 */
import type { JsonSchema } from "../../mcp/schema";
import { exampleAnswer, exampleInput, inputSchema, itemSchema } from "../../mcp/schema";
import { auditOf } from "../../mcp/call";
import { API_BASE, faultsOf } from "../../mcp/openapi";
import { REGISTRY } from "../../mcp/registry";
import { REQUEST_DAYS, type RequestOutcome, type TokenAnalytics } from "../../mcp/requests";
import type { TokenRow } from "../../mcp/tokens";
import { SCOPES, TOKEN_DAYS, TOKENS_MAX } from "../../mcp/tokens";
import { CATEGORIES, type Endpoint } from "../../mcp/types";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  Checkbox,
  CopyText,
  DataTable,
  Dialog,
  EmptyState,
  Facts,
  Field,
  Form,
  Note,
  Pager,
  Select,
  Stats,
  Tabs,
  Time,
  withParams,
} from "../../ui/kit";
import { plural, ukDate } from "../../ui/format";
import { type AdminBase, AdminPage, SecretDialog } from "./frame";
import { BarChart, BarList } from "./charts";

const KINDS = {
  read: { label: "Reads", tone: "ok" },
  write: { label: "Changes", tone: "warn" },
  destructive: { label: "Dangerous", tone: "danger" },
} as const;

const SCOPE_TEXT = {
  read: "Look at anything here. Changes nothing.",
  write: "Everyday changes that can be put back.",
  destructive:
    "Take things away or change who can get in. Each call still needs confirm and a reason.",
} as const;

const KindBadge = ({ kind }: { kind: Endpoint["kind"] }) => (
  <Badge tone={KINDS[kind].tone}>{KINDS[kind].label}</Badge>
);

const Method = ({ e }: { e: Endpoint }) => (
  <code class="method" data-method={e.method.toLowerCase()}>
    {e.method}
  </code>
);

/** Some lines to paste somewhere else. */
function Snippet({ text, label }: { text: string; label: string }) {
  return (
    <div class="snippet">
      <pre class="try-answer" tabindex={0} aria-label={label}>
        {text}
      </pre>
      <button class="btn btn-sm" type="button" data-copy={text} aria-label={`Copy ${label}`}>
        <span class="btn-label">Copy</span>
      </button>
    </div>
  );
}

const TABS = ["endpoints", "tokens", "connect"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = {
  endpoints: "Endpoints",
  tokens: "Tokens",
  connect: "Connect",
};

/** The endpoints the filters in the address ask for. */
export function filterEndpoints(params: URLSearchParams): Endpoint[] {
  const category = params.get("category");
  const kind = params.get("kind");
  const method = params.get("method");
  const words = (params.get("q") ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return REGISTRY.filter((e) => {
    if (category && e.category !== category) return false;
    if (kind && e.kind !== kind) return false;
    if (method && e.method !== method) return false;
    const text = `${e.name} ${e.path} ${e.summary} ${e.description}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

function Endpoints({ url }: { url: URL }) {
  const params = url.searchParams;
  const found = filterEndpoints(params);
  return (
    <>
      <form class="toolbar" data-filter action="/admin/mcp" method="get">
        <Field name="q" type="search" label="Search" value={params.get("q") ?? ""} />
        <Select
          name="category"
          label="About"
          value={params.get("category")}
          options={[
            { value: "", label: "Everything" },
            ...Object.entries(CATEGORIES).map(([value, label]) => ({ value, label })),
          ]}
        />
        <Select
          name="kind"
          label="What it does"
          value={params.get("kind")}
          options={[
            { value: "", label: "Anything" },
            ...Object.entries(KINDS).map(([value, { label }]) => ({ value, label })),
          ]}
        />
        <Select
          name="method"
          label="Method"
          value={params.get("method")}
          options={[
            { value: "", label: "Either" },
            { value: "GET", label: "GET" },
            { value: "POST", label: "POST" },
          ]}
        />
      </form>
      <p class="muted" role="status">
        {found.length} of {REGISTRY.length} endpoints
      </p>
      {found.length ? null : (
        <Card>
          <EmptyState
            icon="code"
            title="Nothing matches"
            text="Try fewer words, or clear a filter."
          >
            <Button href="/admin/mcp">Clear filters</Button>
          </EmptyState>
        </Card>
      )}
      {Object.entries(CATEGORIES).map(([category, title]) => {
        const mine = found.filter((e) => e.category === category);
        return mine.length ? (
          <Card title={title}>
            <ul class="mcp-list">
              {mine.map((e) => (
                <li>
                  <Method e={e} />
                  <span class="cell-2">
                    <a href={`/admin/mcp/${e.name}`}>{e.summary}</a>
                    <small>{e.name}</small>
                  </span>
                  <KindBadge kind={e.kind} />
                </li>
              ))}
            </ul>
          </Card>
        ) : null;
      })}
    </>
  );
}

const STATUS = {
  active: { label: "Active", tone: "ok" },
  expired: { label: "Expired", tone: "neutral" },
  revoked: { label: "Revoked", tone: "neutral" },
} as const;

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

function Tokens({ url, tokens }: { url: URL; tokens: TokenRow[] }) {
  const active = tokens.filter((k) => k.status === "active").length;
  const requests = tokens.reduce((sum, k) => sum + k.requestCount, 0);
  const failures = tokens.reduce((sum, k) => sum + k.failureCount, 0);
  return (
    <>
      {tokens.length ? (
        <Stats
          items={[
            { label: "Tokens", value: tokens.length },
            { label: "Active now", value: active },
            { label: "Requests (30 days)", value: requests },
            { label: "Failed requests", value: failures },
          ]}
        />
      ) : null}
      <Card flush>
        <DataTable
          caption="Tokens"
          url={url}
          rows={tokens}
          empty={
            <EmptyState
              icon="key"
              title="No tokens yet"
              text="Make one for each program that connects, so you can stop one without the others."
            >
              <Button opens="new-token">New token</Button>
            </EmptyState>
          }
          columns={[
            {
              key: "name",
              label: "Token",
              render: (k) => (
                <span class="cell-2">
                  <a href={`/admin/mcp/tokens/${k.id}`}>{k.name}</a>
                  <small>
                    Starts {k.prefix}. {k.scopes.join(", ")}
                  </small>
                </span>
              ),
            },
            {
              key: "status",
              label: "Status",
              render: (k) => <Badge tone={STATUS[k.status].tone}>{STATUS[k.status].label}</Badge>,
            },
            {
              key: "usage",
              label: "Requests",
              render: (k) => (
                <span class="cell-2">
                  <span>{plural(k.requestCount, "request")}</span>
                  <small>{k.failureCount ? `${k.failureCount} failed` : "No failures"}</small>
                </span>
              ),
            },
            {
              key: "ends",
              label: "Ends",
              render: (k) => (k.expiresAt ? ukDate(k.expiresAt) : "Never"),
            },
            {
              key: "used",
              label: "Last request",
              render: (k) => <Time at={k.lastRequestAt ?? k.lastUsedAt} />,
            },
            {
              key: "do",
              label: "",
              end: true,
              render: (k) =>
                k.status !== "active" ? null : (
                  <span class="cluster">
                    {k.copyable ? (
                      <ActionButton
                        size="sm"
                        action={`/api/mcp/tokens/${k.id}/secret`}
                        label={`Copy ${k.name}`}
                      >
                        Copy
                      </ActionButton>
                    ) : null}
                    <ActionButton
                      size="sm"
                      action={`/api/mcp/tokens/${k.id}/rotate`}
                      label={`Replace ${k.name}`}
                      confirm={{
                        title: `Replace ${k.name}?`,
                        body: "The old token stops working straight away, and you are shown a new one.",
                        button: "Replace",
                      }}
                    >
                      Replace
                    </ActionButton>
                    <ActionButton
                      size="sm"
                      variant="danger"
                      action={`/api/mcp/tokens/${k.id}/revoke`}
                      done="Token revoked."
                      label={`Revoke ${k.name}`}
                    >
                      Revoke
                    </ActionButton>
                  </span>
                ),
            },
          ]}
        />
      </Card>
      <p class="muted">
        You can have {TOKENS_MAX} working tokens at once. Tokens last between 1 and {TOKEN_DAYS.max}{" "}
        days, or can be set to never end. Request history is kept for 30 days.
      </p>
    </>
  );
}

const ENV = "LIFESMART_ACCOUNTS_TOKEN";

function Connect({ origin }: { origin: string }) {
  return (
    <>
      <Card title="The server" text="Any program that speaks MCP over HTTP can use this address.">
        <CopyText label="server address" value={`${origin}/api/mcp`} />
      </Card>
      <Note>
        Put the token in an environment variable named <code>{ENV}</code> first. The settings below
        name the variable, so the token itself is never written in a file.
      </Note>
      <Card title="Claude Code" text="In .mcp.json, in the folder you work in.">
        <Snippet
          label="Claude Code settings"
          text={JSON.stringify(
            {
              mcpServers: {
                "lifesmart-accounts": {
                  type: "http",
                  url: `${origin}/api/mcp`,
                  headers: { Authorization: `Bearer \${${ENV}}` },
                },
              },
            },
            null,
            2,
          )}
        />
      </Card>
      <Card title="Cursor" text="In .cursor/mcp.json.">
        <Snippet
          label="Cursor settings"
          text={JSON.stringify(
            {
              mcpServers: {
                "lifesmart-accounts": {
                  url: `${origin}/api/mcp`,
                  headers: { Authorization: `Bearer \${env:${ENV}}` },
                },
              },
            },
            null,
            2,
          )}
        />
      </Card>
      <Card
        title="Antigravity, and anything that only runs a command"
        text="The small script in the repository passes messages on. It reads the token from the same variable."
      >
        <Snippet
          label="command settings"
          text={JSON.stringify(
            {
              mcpServers: {
                "lifesmart-accounts": {
                  command: "node",
                  args: ["<path to lifesmart-platform>/apps/accounts/scripts/mcp-stdio.mjs"],
                },
              },
            },
            null,
            2,
          )}
        />
      </Card>
      <Note>
        A program sees five tools at first: who am I, is it well, list, describe and call. That
        keeps its memory free. Add <code>?tools=all</code> to the address to list every endpoint as
        a tool of its own, or <code>?tools=orgs,billing</code> for some.
      </Note>
    </>
  );
}

export function mcpPage(p: AdminBase & { tokens: TokenRow[]; origin: string }) {
  const asked = p.url.searchParams.get("tab");
  const tab = TABS.find((t) => t === asked) ?? "endpoints";
  return (
    <AdminPage
      {...p}
      title="Developer MCP"
      intro="Everything this site can do, for your own programs. Only you can see this."
      actions={
        <>
          <Button
            href="/api/mcp/openapi.json"
            icon="download"
            attrs={{ download: "mcp-openapi.json" }}
          >
            OpenAPI file
          </Button>
          <Button variant="primary" icon="plus" opens="new-token">
            New token
          </Button>
        </>
      }
    >
      <Tabs
        label="Developer MCP"
        items={TABS.map((t) => ({
          href: t === "endpoints" ? "/admin/mcp" : `/admin/mcp?tab=${t}`,
          label: TAB_LABELS[t],
          current: t === tab,
        }))}
      />
      {tab === "endpoints" ? <Endpoints url={p.url} /> : null}
      {tab === "tokens" ? <Tokens url={p.url} tokens={p.tokens} /> : null}
      {tab === "connect" ? <Connect origin={p.origin} /> : null}
      <Dialog id="new-token" title="New token">
        <Form action="/api/mcp/tokens">
          <Field
            name="name"
            label="Which program is it for?"
            required
            maxlength={60}
            placeholder="Claude on my laptop"
          />
          <fieldset class="stack">
            <legend>What may it do?</legend>
            {SCOPES.map((scope) => (
              <Checkbox
                name="scopes"
                value={scope}
                list
                checked={scope === "read"}
                label={KINDS[scope].label}
                hint={SCOPE_TEXT[scope]}
              />
            ))}
          </fieldset>
          <Field
            name="days"
            type="number"
            label="Days until it ends"
            optional
            value={TOKEN_DAYS.default}
            attrs={{ min: 1, max: TOKEN_DAYS.max }}
            hint={`1 to ${TOKEN_DAYS.max} days. Clear this box for a token that never ends.`}
          />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Make token
            </Button>
          </div>
        </Form>
      </Dialog>
      <SecretDialog
        title="Copy your token"
        text="Store it somewhere safe. You can copy it again from its page later."
      />
    </AdminPage>
  );
}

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
              <fieldset class="stack">
                <legend>What may it do?</legend>
                {SCOPES.map((scope) => (
                  <Checkbox
                    name="scopes"
                    value={scope}
                    list
                    checked={k.scopes.includes(scope)}
                    label={KINDS[scope].label}
                    hint={SCOPE_TEXT[scope]}
                  />
                ))}
              </fieldset>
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

/** A type in a few words. */
function typeOf(s: JsonSchema): string {
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(" or ");
  if (s.anyOf) return [...new Set(s.anyOf.map(typeOf))].join(" or ");
  if (s.type === "array") return `list of ${s.items ? typeOf(s.items) : "anything"}`;
  if (s.type === "null") return "null";
  const names: Record<string, string> = { "date-time": "date and time", date: "date" };
  return names[s.format ?? ""] ?? String(s.type ?? "anything");
}

const limitsOf = (s: JsonSchema) =>
  [
    s.minimum !== undefined && s.minimum > -1e9 ? `at least ${s.minimum}` : null,
    s.maximum !== undefined && s.maximum < 1e9 ? `at most ${s.maximum}` : null,
    s.maxLength !== undefined ? `up to ${s.maxLength} characters` : null,
    s.default !== undefined ? `usually ${JSON.stringify(s.default)}` : null,
  ]
    .filter(Boolean)
    .join(", ");

function Fields({ schema, sent }: { schema: JsonSchema; sent?: boolean }) {
  const all = Object.entries(schema.properties ?? {});
  if (!all.length) return <p class="muted">Nothing.</p>;
  return (
    <dl class="fields">
      {all.map(([name, field]) => {
        const limits = limitsOf(field);
        return (
          <div>
            <dt>
              <code>{name}</code>{" "}
              {sent && schema.required?.includes(name) ? <span class="muted">required</span> : null}
            </dt>
            <dd>
              {typeOf(field)}
              {limits ? `, ${limits}` : null}
              {field.description ? <p class="muted">{field.description}</p> : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** The same call twice: from a terminal, and as an MCP message. */
export function examplesFor(e: Endpoint, origin: string) {
  const input = exampleInput(e);
  const rest = { ...input };
  const path = e.path.replace(/:(\w+)/g, (_, key: string) => {
    delete rest[key];
    return encodeURIComponent(String(input[key]));
  });
  const query = new URLSearchParams(Object.entries(rest).map(([k, v]) => [k, String(v)]));
  const url = `${origin}${API_BASE}${path}${e.method === "GET" && query.size ? `?${query}` : ""}`;
  const lines = [`curl ${quoted(url)}`, `-H "Authorization: Bearer $${ENV}"`];
  if (e.method === "POST") {
    lines.push(`-H 'content-type: application/json'`, `-d ${quoted(JSON.stringify(rest))}`);
  }
  return {
    curl: lines.join(" \\\n  "),
    mcp: JSON.stringify(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: e.name, arguments: input },
      },
      null,
      2,
    ),
  };
}

export function mcpEndpointPage(p: AdminBase & { endpoint: Endpoint; origin: string }) {
  const e = p.endpoint;
  const examples = examplesFor(e, p.origin);
  const facts: [string, string][] = [
    ["Use it when", e.when],
    ["Not for", e.not],
    ["Scope", e.kind],
    ["Left out", e.omits],
    ["Reads", e.cost.tables.join(", ") || "No tables"],
    ["Columns", e.cost.columns],
    ["Rows", e.cost.rows],
    ["Changes", e.effects],
    ["Activity log", auditOf(e).join(", ") || "Nothing"],
    ["Asking twice", e.idempotent ? "Leaves things as asking once does" : "Does it again"],
  ];
  return (
    <AdminPage
      {...p}
      title={e.summary}
      intro={e.description}
      crumbs={[{ href: "/admin/mcp", label: "Developer MCP" }]}
      actions={<KindBadge kind={e.kind} />}
    >
      <Card>
        <p class="cluster">
          <Method e={e} />
          <code>
            {API_BASE}
            {e.path}
          </code>
        </p>
        <CopyText label="tool name" value={e.name} />
        <dl class="fields">
          {facts.map(([name, text]) => (
            <div>
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card
        title="Send"
        text={`With the header Authorization: Bearer and a token.${e.method === "GET" ? " Add If-None-Match with the last ETag to be told when nothing changed." : ""}`}
      >
        <Fields sent schema={inputSchema(e)} />
      </Card>
      <Card
        title="You get"
        text={e.list ? "items, nextCursor and hasMore. Each item has:" : undefined}
      >
        <Fields schema={itemSchema(e)} />
      </Card>
      <Card title="Try it" text="The people and ids here are made up.">
        <h3>From a terminal</h3>
        <Snippet label="curl command" text={examples.curl} />
        <h3>As an MCP message</h3>
        <Snippet label="MCP message" text={examples.mcp} />
        <h3>The answer</h3>
        <Snippet label="answer" text={JSON.stringify(exampleAnswer(e), null, 2)} />
      </Card>
      <Card title="When it does not work">
        <dl class="fields">
          {faultsOf(e).map((fault) => (
            <div>
              <dt>
                {fault.status} <code>{fault.code}</code>
              </dt>
              <dd>{fault.why}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </AdminPage>
  );
}
