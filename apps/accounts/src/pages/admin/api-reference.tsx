import type { OpenApi, Operation } from "../../openapi";
import { Button, Card, CopyText, Note } from "../../ui/kit";
import type { AdminBase } from "./frame";
import { AdminPage } from "./frame";

interface Schema {
  $ref?: string;
  type?: string;
  format?: string;
  description?: string;
  const?: unknown;
  enum?: unknown[];
  anyOf?: Schema[];
  items?: Schema;
  properties?: Record<string, Schema>;
  additionalProperties?: Schema | boolean;
  required?: string[];
}

const refName = (ref: string) => ref.split("/").pop()!;

/** A type in the words of the JSON it describes. */
function TypeName({ of: s }: { of: Schema }) {
  if (s.$ref) return <a href={`#${refName(s.$ref)}`}>{refName(s.$ref)}</a>;
  if (s.const !== undefined) return <code>{JSON.stringify(s.const)}</code>;
  if (s.enum) return <code>{s.enum.map((v) => JSON.stringify(v)).join(" | ")}</code>;
  if (s.anyOf) {
    return (
      <>
        {s.anyOf.map((option, i) => (
          <>
            {i ? " or " : null}
            <TypeName of={option} />
          </>
        ))}
      </>
    );
  }
  if (s.type === "array") {
    return (
      <>
        list of <TypeName of={s.items ?? {}} />
      </>
    );
  }
  if (s.type === "object" && typeof s.additionalProperties === "object" && !s.properties) {
    return (
      <>
        any name to <TypeName of={s.additionalProperties} />
      </>
    );
  }
  const names: Record<string, string> = { "date-time": "date and time", date: "date" };
  return <>{names[s.format ?? ""] ?? s.type ?? "anything"}</>;
}

function Fields({ schema, sent = false }: { schema: Schema; sent?: boolean }) {
  if (!schema.properties) {
    return (
      <p>
        <TypeName of={schema} />
      </p>
    );
  }
  return (
    <dl class="fields">
      {Object.entries(schema.properties).map(([name, field]) => {
        const list = field.type === "array" ? field.items : field;
        const must = schema.required?.includes(name);
        return (
          <div>
            <dt>
              <code>{name}</code>{" "}
              <span class="muted">
                {sent && must ? "required" : null}
                {!sent && !must ? "sometimes" : null}
              </span>
            </dt>
            <dd>
              {list?.properties && !list.$ref ? (
                <>
                  {field.type === "array" ? "A list, each with" : null}
                  <Fields schema={list} sent={sent} />
                </>
              ) : (
                <TypeName of={field} />
              )}
              {field.description ? <p class="muted">{field.description}</p> : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

const only = (content: Record<string, { schema: object }>) =>
  content["application/json"]!.schema as Schema;

function Endpoint({ method, path, op }: { method: string; path: string; op: Operation }) {
  const scheme = Object.keys(op.security[0] ?? {})[0];
  // Reading your own data, or something public, is safe to do from here.
  const canTry = method === "get" && (!scheme || scheme === "cookie");
  const good = op.responses["200"]!;
  const others = Object.entries(op.responses).filter(([status]) => status !== "200");
  return (
    <details class="endpoint" id={op.operationId}>
      <summary>
        <code class="method" data-method={method}>
          {method.toUpperCase()}
        </code>
        <span>
          <strong>{op.summary}</strong>
          <code>{path}</code>
        </span>
      </summary>
      <div class="stack">
        {op.description ? <p>{op.description}</p> : null}
        {op.parameters ? (
          <section>
            <h3>In the address</h3>
            <Fields
              sent
              schema={{
                properties: Object.fromEntries(op.parameters.map((p) => [p.name, p.schema])),
              }}
            />
          </section>
        ) : null}
        {op.requestBody ? (
          <section>
            <h3>Send</h3>
            <Fields sent schema={only(op.requestBody.content)} />
          </section>
        ) : null}
        <section>
          <h3>You get</h3>
          <Fields schema={only(good.content)} />
        </section>
        {others.length ? (
          <section>
            <h3>When it does not work</h3>
            <dl class="fields">
              {others.map(([status, answer]) => (
                <div>
                  <dt>
                    <code>{status}</code>
                  </dt>
                  <dd>
                    {answer.description}: <TypeName of={only(answer.content)} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
        {canTry ? (
          <div class="try">
            <Button size="sm" attrs={{ "data-try": path }}>
              Try it as yourself
            </Button>
            <pre class="try-answer" data-try-answer tabindex={0} aria-label="Answer" hidden />
          </div>
        ) : null}
      </div>
    </details>
  );
}

const GROUPS = [
  ["cookie", "The signed-in person", "For lifesmartfinance.com sites, with the shared cookie."],
  ["introspect", "API keys", "For servers that hold the introspection secret."],
  ["key", "Analytics", "Totals only, never about one person. Needs the analytics API key."],
  ["", "Health", "Open to anyone."],
] as const;

export function apiReferencePage(p: AdminBase & { doc: OpenApi; origin: string }) {
  const all = Object.entries(p.doc.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, op]) => ({ method, path, op })),
  );
  const shapes = Object.entries(p.doc.components.schemas as Record<string, Schema>);
  return (
    <AdminPage
      {...p}
      title="API reference"
      intro="What apps can ask accounts for."
      actions={
        <Button href="/admin/api/openapi.json" icon="download" attrs={{ download: true }}>
          OpenAPI file
        </Button>
      }
    >
      <Note>
        Use the server or browser packages before calling these yourself. They are typed from this
        reference, and the{" "}
        <a href="https://github.com/lifesmart-financial-literacy/lifesmart-platform/blob/main/docs/developers/README.md">
          developer guide
        </a>{" "}
        shows how.
      </Note>
      <Card title="Signing people in" text="Standard OpenID Connect. Point your library at this:">
        <CopyText
          label="Copy discovery address"
          value={`${p.origin}/api/auth/.well-known/openid-configuration`}
        />
      </Card>
      {GROUPS.map(([scheme, title, text]) => (
        <Card title={title} text={text}>
          <div class="endpoints">
            {all
              .filter(({ op }) => (Object.keys(op.security[0] ?? {})[0] ?? "") === scheme)
              .map((e) => (
                <Endpoint {...e} />
              ))}
          </div>
        </Card>
      ))}
      <Card title="Shapes" text="Used by more than one endpoint.">
        <div class="endpoints">
          {shapes.map(([name, schema]) => (
            <details class="endpoint" id={name}>
              <summary>
                <span>
                  <strong>{name}</strong>
                  {schema.description ? <span class="muted">{schema.description}</span> : null}
                </span>
              </summary>
              <Fields schema={schema} />
            </details>
          ))}
        </div>
      </Card>
    </AdminPage>
  );
}
