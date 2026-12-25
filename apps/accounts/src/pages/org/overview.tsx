import { t } from "../../i18n";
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
        ? t("Our data processing agreement has changed. Please read it and agree again.")
        : t("Agree to our data processing agreement."),
      href: `${base}/settings#agreement`,
      button: t("Read it"),
    });
  }
  if (p.late) {
    todo.push({
      text: t`${plural(p.late, "payment is", "payments are")} late.`,
      href: `${base}/billing`,
      button: t("Pay"),
    });
  }
  if (p.waiting) {
    todo.push({
      text: t`${plural(p.waiting, "person is", "people are")} waiting for a tool.`,
      href: `${base}/requests`,
      button: t("Answer"),
    });
  }
  for (const tool of p.tools) {
    if (tool.status === "paused") continue;
    if (tool.endsAt && daysTo(tool.endsAt) <= 30) {
      todo.push({
        text:
          daysTo(tool.endsAt) > 0
            ? t`${tool.name} ends on ${ukDate(tool.endsAt)}.`
            : t`${tool.name} has ended.`,
        href: `${base}/${tool.billed && p.billing ? "billing" : "tools"}`,
        button: tool.billed ? t("See billing") : t("Renew"),
      });
    }
    const state = seatState(tool.used, tool.seats);
    if (state !== "ok") {
      todo.push({
        text: t`${tool.name} has used ${tool.used} of its ${plural(tool.seats!, "seat")}.`,
        href: `${base}/tools`,
        button: t("See seats"),
      });
    }
  }
  const unproven = org.domains.filter((d) => !d.verifiedAt);
  if (unproven.length) {
    todo.push({
      text:
        unproven.length === 1
          ? t`${unproven[0]!.domain} is not proven yet.`
          : t`${unproven.map((d) => d.domain).join(", ")} are not proven yet.`,
      href: `${base}/domains`,
      button: t("Finish"),
    });
  }
  if (org.members.filter((m) => m.role === "owner").length < 2) {
    todo.push({
      text: t("Only one person is an owner. Add a second, in case they leave."),
      href: `${base}/people`,
      button: t("Choose"),
    });
  }
  return (
    <OrgPage {...p} title={t("Overview")} intro={t`${org.name} on LifeSmart.`}>
      <Stats
        items={[
          { label: t("People"), value: org.members.length, href: `${base}/people` },
          { label: t("Invited"), value: org.invites.length, href: `${base}/people` },
          { label: t("Groups"), value: p.groups, href: `${base}/groups` },
          {
            label: t("Tools on"),
            value: p.tools.filter((tool) => tool.status !== "paused").length,
            href: `${base}/tools`,
          },
        ]}
      />
      {todo.length ? (
        <Card title={t("To do")}>
          <ul class="rows">
            {todo.map((tool) => (
              <Row wrap icon="alert" tone="warn" title={tool.text}>
                <Button size="sm" href={tool.href} label={`${tool.button}: ${tool.text}`}>
                  {tool.button}
                </Button>
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      <div class="grid-2">
        <Card title={t("Tools")}>
          {p.tools.length ? (
            <ul class="rows">
              {p.tools.map((tool) => (
                <Row
                  icon="apps"
                  title={tool.name}
                  text={<Seats tool={tool} />}
                  href={`${base}/tools/${tool.id}`}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon="apps"
              title={t("No tools yet")}
              text={t("Ask LifeSmart to turn one on.")}
            >
              <Button href={`${base}/tools`}>{t("See the tools")}</Button>
            </EmptyState>
          )}
        </Card>
        <Card
          title={t("Recent changes")}
          aside={
            <Button size="sm" variant="quiet" href={`${base}/history`}>
              {t("All history")}
            </Button>
          }
        >
          <HistoryList rows={p.history} />
        </Card>
      </div>
    </OrgPage>
  );
}
