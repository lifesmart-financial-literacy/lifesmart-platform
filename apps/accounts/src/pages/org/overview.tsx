import { Button, Card, EmptyState, Row, Stats } from "../../ui/kit";
import { HistoryList } from "./history";
import type { HistoryRow } from "../../orgs/history";
import { type OrgBase, OrgPage, Seats, type ToolUse, baseOf, daysTo } from "./shared";
import type { OrganisationAgreement } from "../../governance/policies";
import { plural, ukDate } from "../../ui/format";
import { seatState } from "../../orgs/seats";

export function overviewPage(
  p: OrgBase & {
    tools: ToolUse[];
    history: HistoryRow[];
    groups: number;
    agreement: OrganisationAgreement | null;
    /** Invoices that should have been paid by now. */
    late: number;
  },
) {
  const { portal } = p;
  const { org } = portal;
  const base = baseOf(portal);
  const todo: { text: string; href: string; button: string }[] = [];
  if (p.agreement?.due && portal.owner && !portal.trust) {
    todo.push({
      text: p.agreement.accepted
        ? "Our data processing agreement has changed. Please read it and agree again."
        : "Agree to our data processing agreement.",
      href: `${base}/settings#agreement`,
      button: "Read it",
    });
  }
  if (p.late) {
    todo.push({
      text: `${plural(p.late, "payment is", "payments are")} late.`,
      href: `${base}/billing`,
      button: "Pay",
    });
  }
  if (p.waiting) {
    todo.push({
      text: `${plural(p.waiting, "person is", "people are")} waiting for a tool.`,
      href: `${base}/requests`,
      button: "Answer",
    });
  }
  for (const t of p.tools) {
    if (t.status === "paused") continue;
    if (t.endsAt && daysTo(t.endsAt) <= 30) {
      todo.push({
        text: `${t.name} ${daysTo(t.endsAt) > 0 ? `ends on ${ukDate(t.endsAt)}` : "has ended"}.`,
        href: `${base}/${t.billed && p.billing ? "billing" : "tools"}`,
        button: t.billed ? "See billing" : "Renew",
      });
    }
    const state = seatState(t.used, t.seats);
    if (state !== "ok") {
      todo.push({
        text: `${t.name} has used ${t.used} of its ${plural(t.seats!, "seat")}.`,
        href: `${base}/tools`,
        button: "See seats",
      });
    }
  }
  const unproven = org.domains.filter((d) => !d.verifiedAt);
  if (unproven.length) {
    todo.push({
      text: `${unproven.map((d) => d.domain).join(", ")} ${unproven.length === 1 ? "is" : "are"} not proven yet.`,
      href: `${base}/domains`,
      button: "Finish",
    });
  }
  if (org.members.filter((m) => m.role === "owner").length < 2) {
    todo.push({
      text: "Only one person is an owner. Add a second, in case they leave.",
      href: `${base}/people`,
      button: "Choose",
    });
  }
  return (
    <OrgPage {...p} title="Overview" intro={`${org.name} on LifeSmart.`}>
      <Stats
        items={[
          { label: "People", value: org.members.length, href: `${base}/people` },
          { label: "Invited", value: org.invites.length, href: `${base}/people` },
          { label: "Groups", value: p.groups, href: `${base}/groups` },
          {
            label: "Tools on",
            value: p.tools.filter((t) => t.status !== "paused").length,
            href: `${base}/tools`,
          },
        ]}
      />
      {todo.length ? (
        <Card title="To do">
          <ul class="rows">
            {todo.map((t) => (
              <Row wrap icon="alert" tone="warn" title={t.text}>
                <Button size="sm" href={t.href} label={`${t.button}: ${t.text}`}>
                  {t.button}
                </Button>
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      <div class="grid-2">
        <Card title="Tools">
          {p.tools.length ? (
            <ul class="rows">
              {p.tools.map((t) => (
                <Row
                  icon="apps"
                  title={t.name}
                  text={<Seats tool={t} />}
                  href={`${base}/tools/${t.id}`}
                />
              ))}
            </ul>
          ) : (
            <EmptyState icon="apps" title="No tools yet" text="Ask LifeSmart to turn one on.">
              <Button href={`${base}/tools`}>See the tools</Button>
            </EmptyState>
          )}
        </Card>
        <Card
          title="Recent changes"
          aside={
            <Button size="sm" variant="quiet" href={`${base}/history`}>
              All history
            </Button>
          }
        >
          <HistoryList rows={p.history} />
        </Card>
      </div>
    </OrgPage>
  );
}
