import { type AdminBase, AdminPage, ExportButton } from "../frame";
import { BarChart, BarList } from "../charts";
import { Card, Stats, Tabs } from "../../../ui/kit";
import type { Insights } from "../../../admin/insights";
import { plural } from "../../../ui/format";

// ---- Insights

const METHOD_NAMES: Record<string, string> = {
  password: "Password",
  google: "Google",
  microsoft: "Microsoft",
  "email code": "Emailed code",
  passkey: "Passkey",
  authenticator: "Password and authenticator",
  "backup code": "Password and backup code",
};

const REASON_NAMES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Wrong email or password",
  INVALID_CODE: "Wrong code",
  INVALID_OTP: "Wrong emailed code",
  OTP_EXPIRED: "Emailed code ran out",
  INVALID_BACKUP_CODE: "Wrong backup code",
  BANNED_USER: "Account disabled",
  EMAIL_NOT_VERIFIED: "Email not confirmed",
  MAINTENANCE: "Maintenance",
};

const percent = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : "0%";

export function insightsPage(p: AdminBase & { data: Insights }) {
  const d = p.data;
  const signIns = d.daily.reduce((n, x) => n + x.signIns, 0);
  const failed = d.daily.reduce((n, x) => n + x.failed, 0);
  const busiest = Math.max(0, ...d.daily.map((x) => x.people));
  const a = d.adoption;
  return (
    <AdminPage
      {...p}
      title="Insights"
      intro="How people use their LifeSmart accounts."
      actions={
        <ExportButton action={`/api/admin/insights/export?days=${d.days}`}>Export</ExportButton>
      }
    >
      <Tabs
        label="Period"
        items={[7, 30, 90].map((days) => ({
          href: `/admin/insights?days=${days}`,
          label: `${days} days`,
          current: days === d.days,
        }))}
      />
      <Stats
        items={[
          { label: "Sign-ins", value: signIns },
          { label: "Most people in a day", value: busiest },
          { label: "Failed sign-ins", value: failed },
          { label: "With a second step", value: percent(a.either, a.people) },
        ]}
      />
      <Card title="People signing in" text="Different people each day.">
        <BarChart
          label="People signing in each day"
          unit={["person", "people"]}
          bars={d.daily.map((x) => ({ at: x.day, value: x.people }))}
        />
      </Card>
      <Card title="Failed sign-ins" text="A sudden rise can mean someone is guessing passwords.">
        <BarChart
          label="Failed sign-ins each day"
          unit={["failed sign-in", "failed sign-ins"]}
          tone="danger"
          bars={d.daily.map((x) => ({ at: x.day, value: x.failed }))}
        />
      </Card>
      <div class="grid-2">
        <Card title="How people sign in">
          <BarList
            label="Sign-ins by method"
            rows={d.methods.map((m) => ({ name: METHOD_NAMES[m.name] ?? m.name, value: m.n }))}
          />
        </Card>
        <Card title="Why sign-ins fail">
          <BarList
            label="Failed sign-ins by reason"
            rows={d.reasons.map((r) => ({
              name: REASON_NAMES[r.name] ?? "Something else",
              value: r.n,
            }))}
          />
        </Card>
        <Card title="Second step" text={`Out of ${plural(a.people, "person", "people")}.`}>
          <BarList
            label="People with a second step"
            rows={[
              { name: "Authenticator app", value: a.authenticator, of: a.people },
              { name: "Passkey", value: a.passkey, of: a.people },
              { name: "Either", value: a.either, of: a.people },
            ].map((r) => ({ ...r, note: `${r.value} (${percent(r.value, a.people)})` }))}
          />
        </Card>
        <Card title="Invitations" text={`${d.invites.sent} sent in this period.`}>
          <BarList
            label="What happened to invitations"
            empty="None sent in this period."
            rows={
              d.invites.sent
                ? [
                    { name: "Accepted", value: d.invites.accepted, of: d.invites.sent },
                    { name: "Still waiting", value: d.invites.waiting, of: d.invites.sent },
                    { name: "Ran out", value: d.invites.expired, of: d.invites.sent },
                    { name: "Withdrawn", value: d.invites.revoked, of: d.invites.sent },
                  ]
                : []
            }
          />
        </Card>
        <Card title="Organisations" text="Members who signed in.">
          <BarList
            label="Active members by organisation"
            empty="No organisations yet."
            rows={d.organisations.map((o) => ({
              name: o.name,
              href: `/admin/orgs/${o.id}`,
              value: o.active,
              of: o.members,
              note: `${o.active} of ${o.members}`,
            }))}
          />
        </Card>
        <Card title="Apps opened">
          <BarList
            label="Sign-ins to each app"
            rows={d.apps.map((x) => ({ name: x.name, value: x.n }))}
          />
        </Card>
      </div>
    </AdminPage>
  );
}
