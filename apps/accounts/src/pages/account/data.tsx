import { t } from "../../i18n";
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

const keptUntil = (held: Held) =>
  toYou(held.keep).replace("the account is deleted", "you delete your account");
const shown = (held: Held) => held.erase !== "none" && held.why !== "Staff only";

/** Everything this page takes from the map, so no translation of it can go missing. */
export const dataMessages = () => [
  ...DATA.flatMap(({ area, purpose, tables }) => {
    const held = Object.entries(tables).filter(([, h]) => shown(h));
    return held.length
      ? [
          area,
          purpose,
          ...held.flatMap(([name, h]) => [
            toYou(h.holds),
            ...(CHOSEN.includes(name) ? [] : [keptUntil(h)]),
            ...(h.erase === "kept" ? [h.why!] : []),
          ]),
        ]
      : [];
  }),
  ...SUBPROCESSORS.flatMap((s) => [s.does, s.data]),
];
/** Tables whose period is a setting. */
const CHOSEN = ["session", "verification", "email_log", "audit_log"];

/** What is held, why and for how long, from the map the nightly clean-up works from. */
export function dataPage(props: Base & { periods: Periods }) {
  const { sessionDays, tokenDays, emailDays, auditDays } = props.periods;
  // These four are settings, so the page gives the number in use today.
  const chosen: Record<string, string> = {
    session: t`${sessionDays} days after it ends`,
    verification: t`${tokenDays} days after it runs out`,
    email_log: t`${emailDays} days`,
    audit_log: t`${auditDays} days`,
  };
  const kept: Held[] = [];
  const areas = DATA.map(({ area, purpose, tables }) => {
    const byTime = new Map<string, Set<string>>();
    for (const [name, held] of Object.entries(tables)) {
      if (!shown(held)) continue;
      if (held.erase === "kept") kept.push(held);
      const time = chosen[name] ?? t(keptUntil(held));
      byTime.set(time, (byTime.get(time) ?? new Set()).add(t(toYou(held.holds))));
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
      title={t("What we hold, and for how long")}
      crumbs={[{ href: "/privacy", label: t("Privacy") }]}
      intro={t("Everything LifeSmart Accounts keeps about you. Older data is deleted every night.")}
    >
      {areas.map(({ area, purpose, byTime }) => (
        <Card title={t(area)} text={t(purpose)}>
          <Facts stack items={[...byTime].map(([time, holds]) => [time, list(holds)])} />
        </Card>
      ))}
      <Card
        title={t("What stays after you delete your account")}
        text={t("Everything else goes straight away.")}
      >
        <Facts stack items={kept.map((held) => [t(toYou(held.holds)), `${t(held.why!)}.`])} />
      </Card>
      <Card
        title={t("Who helps us run it")}
        text={t("These companies handle some of this data for us.")}
      >
        <Facts stack items={SUBPROCESSORS.map((s) => [s.name, `${t(s.does)}. ${t(s.data)}.`])} />
      </Card>
      <Note>{t`Each LifeSmart app keeps its own data. If your school or work gave you this account, they decide who is in it. ${(<a href="/help?topic=privacy#contact">{t("Ask us")}</a>)} about either.`}</Note>
    </AccountPage>
  );
}
