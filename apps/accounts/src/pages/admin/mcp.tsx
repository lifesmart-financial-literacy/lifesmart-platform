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
import { SCOPES, TOKEN_DAYS, TOKENS_MAX, type Scope, type TokenRow } from "../../mcp/tokens";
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
  Field,
  Form,
  Note,
  Select,
  Stats,
  Switch,
  Tabs,
  Time,
} from "../../ui/kit";
import { plural, ukDate } from "../../ui/format";
import { type AdminBase, AdminPage, SecretDialog } from "./frame";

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

export const STATUS = {
  active: { label: "Active", tone: "ok" },
  expired: { label: "Expired", tone: "neutral" },
  revoked: { label: "Revoked", tone: "neutral" },
} as const;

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
                    {k.permissions.length ? `, limited to ${k.permissions.length} endpoints` : ""}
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

/** The three categories, with an optional endpoint list inside each one. */
export function PermissionPicker({
  scopes,
  permissions,
}: {
  scopes: Scope[];
  permissions: string[];
}) {
  const all = scopes.length === SCOPES.length && permissions.length === 0;
  return (
    <fieldset class="field" data-field="scopes" data-permission-picker="true">
      <legend>What may it do?</legend>
      <Switch
        name="allPermissions"
        label="All permissions"
        hint="Allow every endpoint the MCP can call."
        checked={all}
        attrs={{ "data-all-permissions": true }}
      />
      <p class="hint">
        Pick the three categories, or open a category to limit it to specific endpoints. Leave an
        endpoint list empty to allow every endpoint of that kind.
      </p>
      {SCOPES.map((scope) => {
        const endpoints = REGISTRY.filter((e) => e.kind === scope && !e.quiet);
        const chosen = endpoints.filter((e) => permissions.includes(e.name)).length;
        return (
          <div class="permission-group" data-permission-group={scope}>
            <Checkbox
              name="scopes"
              value={scope}
              list
              checked={scopes.includes(scope)}
              label={KINDS[scope].label}
              hint={SCOPE_TEXT[scope]}
              attrs={{ "data-scope": scope }}
            />
            <details class="more">
              <summary>
                {chosen ? `${chosen} specific endpoints chosen` : "Choose specific endpoints"}
              </summary>
              <div class="permission-list">
                {Object.entries(CATEGORIES).map(([category, title]) => {
                  const list = endpoints.filter((e) => e.category === category);
                  return list.length ? (
                    <>
                      <p class="label">{title}</p>
                      {list.map((e) => (
                        <Checkbox
                          name="permissions"
                          value={e.name}
                          list
                          checked={permissions.includes(e.name)}
                          label={e.summary}
                          hint={e.name}
                          attrs={{
                            "data-permission": e.name,
                            "data-permission-kind": scope,
                          }}
                        />
                      ))}
                    </>
                  ) : null;
                })}
              </div>
            </details>
          </div>
        );
      })}
      <p class="field-error" hidden />
    </fieldset>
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
          <PermissionPicker scopes={["read"]} permissions={[]} />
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
