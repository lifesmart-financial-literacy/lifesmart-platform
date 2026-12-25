import { type AccessRequest, type OrgRequest, requestText } from "../../orgs/requests";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Choices,
  Dialog,
  EmptyState,
  Field,
  Form,
  Row,
  TextArea,
  Time,
  type Tone,
} from "../../ui/kit";
import {
  type Group,
  type OrgBase,
  OrgPage,
  Seats,
  type ToolUse,
  apiOf,
  baseOf,
  daysTo,
  toolState,
} from "./shared";
import { ORG_ROLE_LABELS } from "../../ui/layout";
import { Picker } from "./people";
import type { Portal } from "../../orgs/portal";
import { plural, ukDate } from "../../ui/format";

// ---- Tools and seats

function AskDialog(props: {
  portal: Portal;
  id: string;
  kind: "seats" | "tool" | "renewal";
  tool: { id: string; name: string };
  used?: number;
}) {
  const { kind, tool, id } = props;
  const title = {
    seats: `More seats for ${tool.name}`,
    tool: `Ask for ${tool.name}`,
    renewal: `Renew ${tool.name}`,
  }[kind];
  return (
    <Dialog id={id} title={title} text="This goes to LifeSmart. The answer comes by email.">
      <Form
        action={`${apiOf(props.portal)}/requests`}
        payload={{ kind, toolId: tool.id }}
        done="Sent to LifeSmart."
      >
        <Field
          name="seats"
          id={`${id}-seats`}
          type="number"
          label={kind === "seats" ? "Seats you need in total" : "Seats you need"}
          required={kind === "seats"}
          optional={kind !== "seats"}
          attrs={{ min: 1, max: 100_000 }}
        />
        <TextArea
          name="note"
          id={`${id}-note`}
          label="Anything we should know"
          optional
          maxlength={1000}
        />
        <div class="form-actions">
          <Button variant="primary" type="submit">
            Send request
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

export function toolsPage(
  p: OrgBase & { tools: ToolUse[]; more: { id: string; name: string }[]; asks: OrgRequest[] },
) {
  const { portal } = p;
  const base = baseOf(portal);
  const asked = (kind: string, tool: string) =>
    p.asks.some((a) => a.status === "waiting" && a.kind === kind && a.toolId === tool);
  return (
    <OrgPage
      {...p}
      title="Tools and seats"
      intro="One seat is one person who can open the tool. Owners and admins can open them all."
    >
      {p.tools.map((t) => {
        const state = toolState(t);
        return (
          <Card
            title={t.name}
            id={`tool-${t.id}`}
            text={
              <>
                {t.restricted ? "Only some people can open it." : "Everyone here can open it."}
                {t.endsAt && daysTo(t.endsAt) > 0 ? ` Ends on ${ukDate(t.endsAt)}.` : ""}
              </>
            }
            aside={<Badge tone={state.tone}>{state.label}</Badge>}
          >
            <Seats tool={t} />
            <div class="form-actions">
              <Button href={`${base}/tools/${t.id}`} label={`Who can open it: ${t.name}`}>
                Who can open it
              </Button>
              {!portal.manage ? null : asked("seats", t.id) ? (
                <Badge tone="info">More seats asked for</Badge>
              ) : t.seats != null ? (
                <Button opens={`seats-${t.id}`} label={`Ask for more seats for ${t.name}`}>
                  Ask for more seats
                </Button>
              ) : null}
              {t.billed ? (
                p.billing && (
                  <Button href={`${base}/billing`} label={`Billing for ${t.name}`}>
                    Billing
                  </Button>
                )
              ) : !portal.manage || !t.endsAt ? null : asked("renewal", t.id) ? (
                <Badge tone="info">Renewal asked for</Badge>
              ) : (
                <Button opens={`renew-${t.id}`} label={`Ask to renew ${t.name}`}>
                  Ask to renew
                </Button>
              )}
            </div>
            <AskDialog portal={portal} id={`seats-${t.id}`} kind="seats" tool={t} />
            <AskDialog portal={portal} id={`renew-${t.id}`} kind="renewal" tool={t} />
          </Card>
        );
      })}
      {p.more.length ? (
        <Card title="Other LifeSmart tools">
          <ul class="rows">
            {p.more.map((t) => (
              <Row icon="apps" title={t.name}>
                {asked("tool", t.id) ? (
                  <Badge tone="info">Asked for</Badge>
                ) : portal.manage ? (
                  <Button size="sm" opens={`ask-${t.id}`} label={`Ask for it: ${t.name}`}>
                    Ask for it
                  </Button>
                ) : null}
              </Row>
            ))}
          </ul>
          {p.more.map((t) => (
            <AskDialog portal={portal} id={`ask-${t.id}`} kind="tool" tool={t} />
          ))}
        </Card>
      ) : null}
    </OrgPage>
  );
}

export function toolPage(
  p: OrgBase & {
    tool: ToolUse;
    groups: Group[];
    shared: { groups: string[]; people: string[] };
    users: string[];
  },
) {
  const { portal, tool } = p;
  const { org } = portal;
  const using = new Set(p.users);
  const users = org.members.filter((m) => using.has(m.userId));
  const state = toolState(tool);
  return (
    <OrgPage
      {...p}
      title={tool.name}
      crumbs={[{ href: `${baseOf(portal)}/tools`, label: "Tools and seats" }]}
      intro={
        <span class="cluster">
          <Badge tone={state.tone}>{state.label}</Badge>
          <Seats tool={tool} />
        </span>
      }
    >
      {portal.manage ? (
        <Card title="Who can open it">
          <Form
            action={`${apiOf(portal)}/tools/${tool.id}/access`}
            done={`${tool.name} saved.`}
            guard
          >
            <Choices
              name="who"
              legend={`Who can open ${tool.name}`}
              value={tool.restricted ? "some" : "everyone"}
              options={[
                { value: "everyone", label: "Everyone here" },
                { value: "some", label: "Only the people and groups below" },
              ]}
              hint="Owners and admins can always open it, and use a seat."
            />
            <div class="grid-2">
              {p.groups.length ? (
                <Picker
                  id="pick-groups"
                  name="groupIds"
                  label="Groups"
                  options={p.groups.map((g) => ({
                    value: g.id,
                    label: g.name,
                    hint: plural(g.people, "person", "people"),
                    checked: p.shared.groups.includes(g.id),
                  }))}
                />
              ) : (
                <p class="hint">
                  No groups yet. <a href={`${baseOf(portal)}/groups`}>Add one</a> to share a tool
                  with a class or team.
                </p>
              )}
              <Picker
                id="pick-users"
                name="userIds"
                label="People"
                options={org.members
                  .filter((m) => m.role === "member")
                  .map((m) => ({
                    value: m.userId,
                    label: m.name || m.email || "Unknown",
                    hint: m.name ? (m.email ?? undefined) : undefined,
                    checked: p.shared.people.includes(m.userId),
                  }))}
              />
            </div>
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Save who can open it
              </Button>
            </div>
          </Form>
        </Card>
      ) : null}
      <Card title={`${plural(users.length, "person", "people")} can open it now`}>
        <ul class="rows">
          {users.slice(0, 200).map((m) => (
            <Row
              title={m.name || m.email}
              text={m.name ? m.email : undefined}
              lead={<Avatar name={m.name} email={m.email} size="sm" />}
            >
              {m.role === "member" ? null : <Badge>{ORG_ROLE_LABELS[m.role]}</Badge>}
            </Row>
          ))}
        </ul>
        {users.length > 200 ? <p class="muted">And {users.length - 200} more.</p> : null}
      </Card>
    </OrgPage>
  );
}

// ---- Requests

const ANSWER: Record<string, { label: string; tone: Tone }> = {
  waiting: { label: "Waiting", tone: "warn" },
  approved: { label: "Approved", tone: "ok" },
  done: { label: "Yes", tone: "ok" },
  denied: { label: "Turned down", tone: "neutral" },
  declined: { label: "Not this time", tone: "neutral" },
};

/** One question and its answer buttons. Staff see the same thing in the console. */
export function AccessRow(props: { request: AccessRequest; action: string | null; org?: boolean }) {
  const r = props.request;
  const who = r.name || r.email;
  const dialog = (approve: boolean) => (
    <Dialog
      id={`${approve ? "yes" : "no"}-${r.id}`}
      title={approve ? `Give ${who} ${r.appName}?` : `Turn down ${who}?`}
      text="We email them your answer."
    >
      <Form action={props.action!} payload={{ approve }} done="Answered.">
        <TextArea
          name="reply"
          id={`${approve ? "yes" : "no"}-${r.id}-reply`}
          label="Message to them"
          optional
          maxlength={500}
        />
        <div class="form-actions">
          <Button variant={approve ? "primary" : "danger"} type="submit">
            {approve ? "Give access" : "Turn down"}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
  return (
    <Row
      wrap
      icon="user"
      title={`${who} asked for ${r.appName}`}
      text={
        <>
          {r.name ? `${r.email}. ` : ""}
          {props.org && r.organisationName ? `${r.organisationName}. ` : ""}
          {r.reason ? `"${r.reason}", ` : ""}
          <Time at={r.createdAt} />
          {r.decidedBy ? `. Answered by ${r.decidedBy}` : ""}
          {r.reply ? `: "${r.reply}"` : ""}
        </>
      }
    >
      {r.status !== "waiting" || !props.action ? (
        <Badge tone={ANSWER[r.status]!.tone}>{ANSWER[r.status]!.label}</Badge>
      ) : (
        <>
          <Button size="sm" variant="primary" opens={`yes-${r.id}`} label={`Approve ${who}`}>
            Approve
          </Button>
          <Button size="sm" opens={`no-${r.id}`} label={`Turn down ${who}`}>
            Turn down
          </Button>
          {dialog(true)}
          {dialog(false)}
        </>
      )}
    </Row>
  );
}

export function requestsPage(p: OrgBase & { access: AccessRequest[]; asks: OrgRequest[] }) {
  const { portal } = p;
  const waiting = p.access.filter((r) => r.status === "waiting");
  const answered = p.access.filter((r) => r.status !== "waiting");
  const row = (r: AccessRequest) => (
    <AccessRow
      request={r}
      action={portal.manage ? `${apiOf(portal)}/access-requests/${r.id}` : null}
    />
  );
  return (
    <OrgPage {...p} title="Requests" intro="Who is asking for a tool, and what you asked us for.">
      <Card title="Waiting for you">
        {waiting.length ? (
          <ul class="rows">{waiting.map(row)}</ul>
        ) : (
          <EmptyState
            icon="check"
            title="Nothing waiting"
            text="When someone asks for a tool they cannot open, it shows here."
          />
        )}
      </Card>
      {p.asks.length ? (
        <Card title="Asked of LifeSmart">
          <ul class="rows">
            {p.asks.map((r) => (
              <Row
                icon="mail"
                title={requestText(r).replace(/^./, (ch) => ch.toUpperCase())}
                text={
                  <>
                    {r.createdBy}, <Time at={r.createdAt} />
                    {r.reply ? `. LifeSmart said: "${r.reply}"` : ""}
                  </>
                }
              >
                <Badge tone={ANSWER[r.status]!.tone}>{ANSWER[r.status]!.label}</Badge>
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      {answered.length ? (
        <Card title="Answered">
          <ul class="rows">{answered.map(row)}</ul>
        </Card>
      ) : null}
    </OrgPage>
  );
}
