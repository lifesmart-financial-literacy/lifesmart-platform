import { m, t } from "../../i18n";
import { type AccessRequest, type OrgRequest, askTitle } from "../../orgs/requests";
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
import { orgRole } from "../../ui/layout";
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
    seats: t`More seats for ${tool.name}`,
    tool: t`Ask for ${tool.name}`,
    renewal: t`Renew ${tool.name}`,
  }[kind];
  return (
    <Dialog id={id} title={title} text={t("This goes to LifeSmart. The answer comes by email.")}>
      <Form
        action={`${apiOf(props.portal)}/requests`}
        payload={{ kind, toolId: tool.id }}
        done={t("Sent to LifeSmart.")}
      >
        <Field
          name="seats"
          id={`${id}-seats`}
          type="number"
          label={kind === "seats" ? t("Seats you need in total") : t("Seats you need")}
          required={kind === "seats"}
          optional={kind !== "seats"}
          attrs={{ min: 1, max: 100_000 }}
        />
        <TextArea
          name="note"
          id={`${id}-note`}
          label={t("Anything we should know")}
          optional
          maxlength={1000}
        />
        <div class="form-actions">
          <Button variant="primary" type="submit">
            {t("Send request")}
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
      title={t("Tools and seats")}
      intro={t(
        "One seat is one person who can open the tool. Owners and admins can open them all.",
      )}
    >
      {p.tools.map((tool) => {
        const state = toolState(tool);
        return (
          <Card
            title={tool.name}
            id={`tool-${tool.id}`}
            text={
              <>
                {tool.restricted
                  ? t("Only some people can open it.")
                  : t("Everyone here can open it.")}
                {tool.endsAt && daysTo(tool.endsAt) > 0 ? t` Ends on ${ukDate(tool.endsAt)}.` : ""}
              </>
            }
            aside={<Badge tone={state.tone}>{state.label}</Badge>}
          >
            <Seats tool={tool} />
            <div class="form-actions">
              <Button href={`${base}/tools/${tool.id}`} label={t`Who can open it: ${tool.name}`}>
                {t("Who can open it")}
              </Button>
              {!portal.manage ? null : asked("seats", tool.id) ? (
                <Badge tone="info">{t("More seats asked for")}</Badge>
              ) : tool.seats != null ? (
                <Button opens={`seats-${tool.id}`} label={t`Ask for more seats for ${tool.name}`}>
                  {t("Ask for more seats")}
                </Button>
              ) : null}
              {tool.billed ? (
                p.billing && (
                  <Button href={`${base}/billing`} label={t`Billing for ${tool.name}`}>
                    {t("Billing")}
                  </Button>
                )
              ) : !portal.manage || !tool.endsAt ? null : asked("renewal", tool.id) ? (
                <Badge tone="info">{t("Renewal asked for")}</Badge>
              ) : (
                <Button opens={`renew-${tool.id}`} label={t`Ask to renew ${tool.name}`}>
                  {t("Ask to renew")}
                </Button>
              )}
            </div>
            <AskDialog portal={portal} id={`seats-${tool.id}`} kind="seats" tool={tool} />
            <AskDialog portal={portal} id={`renew-${tool.id}`} kind="renewal" tool={tool} />
          </Card>
        );
      })}
      {p.more.length ? (
        <Card title={t("Other LifeSmart tools")}>
          <ul class="rows">
            {p.more.map((tool) => (
              <Row icon="apps" title={tool.name}>
                {asked("tool", tool.id) ? (
                  <Badge tone="info">{t("Asked for")}</Badge>
                ) : portal.manage ? (
                  <Button size="sm" opens={`ask-${tool.id}`} label={t`Ask for it: ${tool.name}`}>
                    {t("Ask for it")}
                  </Button>
                ) : null}
              </Row>
            ))}
          </ul>
          {p.more.map((tool) => (
            <AskDialog portal={portal} id={`ask-${tool.id}`} kind="tool" tool={tool} />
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
      crumbs={[{ href: `${baseOf(portal)}/tools`, label: t("Tools and seats") }]}
      intro={
        <span class="cluster">
          <Badge tone={state.tone}>{state.label}</Badge>
          <Seats tool={tool} />
        </span>
      }
    >
      {portal.manage ? (
        <Card title={t("Who can open it")}>
          <Form
            action={`${apiOf(portal)}/tools/${tool.id}/access`}
            done={t`${tool.name} saved.`}
            guard
          >
            <Choices
              name="who"
              legend={t`Who can open ${tool.name}`}
              value={tool.restricted ? "some" : "everyone"}
              options={[
                { value: "everyone", label: t("Everyone here") },
                { value: "some", label: t("Only the people and groups below") },
              ]}
              hint={t("Owners and admins can always open it, and use a seat.")}
            />
            <div class="grid-2">
              {p.groups.length ? (
                <Picker
                  id="pick-groups"
                  name="groupIds"
                  label={t("Groups")}
                  options={p.groups.map((g) => ({
                    value: g.id,
                    label: g.name,
                    hint: plural(g.people, "person", "people"),
                    checked: p.shared.groups.includes(g.id),
                  }))}
                />
              ) : (
                <p class="hint">{t`No groups yet. ${(<a href={`${baseOf(portal)}/groups`}>{t("Add one")}</a>)} to share a tool with a class or team.`}</p>
              )}
              <Picker
                id="pick-users"
                name="userIds"
                label={t("People")}
                options={org.members
                  .filter((m) => m.role === "member")
                  .map((m) => ({
                    value: m.userId,
                    label: m.name || m.email || t("Unknown"),
                    hint: m.name ? (m.email ?? undefined) : undefined,
                    checked: p.shared.people.includes(m.userId),
                  }))}
              />
            </div>
            <div class="form-actions">
              <Button variant="primary" type="submit">
                {t("Save who can open it")}
              </Button>
            </div>
          </Form>
        </Card>
      ) : null}
      <Card title={t`${plural(users.length, "person", "people")} can open it now`}>
        <ul class="rows">
          {users.slice(0, 200).map((m) => (
            <Row
              title={m.name || m.email}
              text={m.name ? m.email : undefined}
              lead={<Avatar name={m.name} email={m.email} size="sm" />}
            >
              {m.role === "member" ? null : <Badge>{orgRole(m.role)}</Badge>}
            </Row>
          ))}
        </ul>
        {users.length > 200 ? <p class="muted">{t`And ${users.length - 200} more.`}</p> : null}
      </Card>
    </OrgPage>
  );
}

// ---- Requests

const ANSWER: Record<string, { label: string; tone: Tone }> = {
  waiting: { label: m("Waiting"), tone: "warn" },
  approved: { label: m("Approved"), tone: "ok" },
  done: { label: m("Yes"), tone: "ok" },
  denied: { label: m("Turned down"), tone: "neutral" },
  declined: { label: m("Not this time"), tone: "neutral" },
};

/** One question and its answer buttons. Staff see the same thing in the console. */
export function AccessRow(props: { request: AccessRequest; action: string | null; org?: boolean }) {
  const r = props.request;
  const who = r.name || r.email;
  const dialog = (approve: boolean) => (
    <Dialog
      id={`${approve ? "yes" : "no"}-${r.id}`}
      title={approve ? t`Give ${who} ${r.appName}?` : t`Turn down ${who}?`}
      text={t("We email them your answer.")}
    >
      <Form action={props.action!} payload={{ approve }} done={t("Answered.")}>
        <TextArea
          name="reply"
          id={`${approve ? "yes" : "no"}-${r.id}-reply`}
          label={t("Message to them")}
          optional
          maxlength={500}
        />
        <div class="form-actions">
          <Button variant={approve ? "primary" : "danger"} type="submit">
            {approve ? t("Give access") : t("Turn down")}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
  return (
    <Row
      wrap
      icon="user"
      title={t`${who} asked for ${r.appName}`}
      text={
        <>
          {r.name ? `${r.email}. ` : ""}
          {props.org && r.organisationName ? `${r.organisationName}. ` : ""}
          {r.reason ? `"${r.reason}", ` : ""}
          <Time at={r.createdAt} />
          {r.decidedBy ? t`. Answered by ${r.decidedBy}` : ""}
          {r.reply ? `: "${r.reply}"` : ""}
        </>
      }
    >
      {r.status !== "waiting" || !props.action ? (
        <Badge tone={ANSWER[r.status]!.tone}>{t(ANSWER[r.status]!.label)}</Badge>
      ) : (
        <>
          <Button size="sm" variant="primary" opens={`yes-${r.id}`} label={t`Approve ${who}`}>
            {t("Approve")}
          </Button>
          <Button size="sm" opens={`no-${r.id}`} label={t`Turn down ${who}`}>
            {t("Turn down")}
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
    <OrgPage
      {...p}
      title={t("Requests")}
      intro={t("Who is asking for a tool, and what you asked us for.")}
    >
      <Card title={t("Waiting for you")}>
        {waiting.length ? (
          <ul class="rows">{waiting.map(row)}</ul>
        ) : (
          <EmptyState
            icon="check"
            title={t("Nothing waiting")}
            text={t("When someone asks for a tool they cannot open, it shows here.")}
          />
        )}
      </Card>
      {p.asks.length ? (
        <Card title={t("Asked of LifeSmart")}>
          <ul class="rows">
            {p.asks.map((r) => (
              <Row
                icon="mail"
                title={askTitle(r)}
                text={
                  <>
                    {r.createdBy}, <Time at={r.createdAt} />
                    {r.reply ? t`. LifeSmart said: "${r.reply}"` : ""}
                  </>
                }
              >
                <Badge tone={ANSWER[r.status]!.tone}>{t(ANSWER[r.status]!.label)}</Badge>
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      {answered.length ? (
        <Card title={t("Answered")}>
          <ul class="rows">{answered.map(row)}</ul>
        </Card>
      ) : null}
    </OrgPage>
  );
}
