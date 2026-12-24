import { DATA, type Held, SUBPROCESSORS } from "../../governance/data-map";
import type { DataRetention } from "../../retention";
import { Card, Facts, Note } from "../../ui/kit";
import { AccountPage } from "../../ui/layout";
import type { Base } from "./other";

export type Periods = Pick<DataRetention, "sessionDays" | "tokenDays"> & {
  emailDays: number;
  auditDays: number;
};

/** The map talks about somebody. This page talks to them. */
const toYou = (text: string) =>
  text
    .replace(/\bthey\b/g, "you")
    .replace(/\bthem\b/g, "you")
    .replace(/\btheir\b/g, "your")
    .replace(/\bTheir\b/g, "Your");

/** What is held, why and for how long, from the map the nightly clean-up works from. */
export function dataPage(props: Base & { periods: Periods }) {
  const { sessionDays, tokenDays, emailDays, auditDays } = props.periods;
  // These four are settings, so the page gives the number in use today.
  const chosen: Record<string, string> = {
    session: `${sessionDays} days after it ends`,
    verification: `${tokenDays} days after it runs out`,
    email_log: `${emailDays} days`,
    audit_log: `${auditDays} days`,
  };
  const kept: Held[] = [];
  const areas = DATA.map(({ area, purpose, tables }) => {
    const byTime = new Map<string, Set<string>>();
    for (const [name, held] of Object.entries(tables)) {
      if (held.erase === "none" || held.why === "Staff only") continue;
      if (held.erase === "kept") kept.push(held);
      const time = toYou(chosen[name] ?? held.keep).replace(
        "the account is deleted",
        "you delete your account",
      );
      byTime.set(time, (byTime.get(time) ?? new Set()).add(toYou(held.holds)));
    }
    return { area, purpose, byTime };
  }).filter(({ byTime }) => byTime.size);
  const list = (items: Iterable<string>) => (
    <ul class="bullets">
      {[...items].map((item) => (
        <li>{item}</li>
      ))}
    </ul>
  );
  return (
    <AccountPage
      {...props}
      narrow
      title="What we hold, and for how long"
      crumbs={[{ href: "/privacy", label: "Privacy" }]}
      intro="Everything LifeSmart Accounts keeps about you. Older data is deleted every night."
    >
      {areas.map(({ area, purpose, byTime }) => (
        <Card title={area} text={purpose}>
          <Facts items={[...byTime].map(([time, holds]) => [time, list(holds)])} />
        </Card>
      ))}
      <Card
        title="What stays after you delete your account"
        text="Everything else goes straight away."
      >
        <Facts items={kept.map((held) => [toYou(held.holds), `${held.why}.`])} />
      </Card>
      <Card title="Who helps us run it" text="These companies handle some of this data for us.">
        <Facts items={SUBPROCESSORS.map((s) => [s.name, `${s.does}. ${s.data}.`])} />
      </Card>
      <Note>
        Each LifeSmart app keeps its own data. If your school or work gave you this account, they
        decide who is in it. <a href="/help?topic=privacy#contact">Ask us</a> about either.
      </Note>
    </AccountPage>
  );
}
