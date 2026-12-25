import { m, t } from "../../i18n";
import { Avatar, Note, type Tone } from "../../ui/kit";
import type { IconName } from "../../ui/icons";
import { type NavItem, orgRole, type PageProps, Shell } from "../../ui/layout";
import type { Portal } from "../../orgs/portal";
import type { PropsWithChildren } from "hono/jsx";
import type { Site } from "../../ui/document";
import type { Viewer } from "../../viewer";
import { plural, ukDate } from "../../ui/format";
import { seatState } from "../../orgs/seats";

export interface OrgBase {
  site: Site;
  viewer: Viewer;
  url: URL;
  portal: Portal;
  logo: string | null;
  /** Requests waiting for this organisation to answer. */
  waiting: number;
  /** Whether there is a Billing page to show. */
  billing: boolean;
}

export interface Group {
  id: string;
  name: string;
  kind: string;
  parentId: string | null;
  people: number;
}

/** One tool the organisation has, and how full it is. */
export interface ToolUse {
  id: string;
  name: string;
  status: string;
  seats: number | null;
  used: number;
  endsAt: string | null;
  graceDays: number;
  restricted: boolean;
  /** A subscription pays for it. */
  billed: boolean;
}

export const GROUP_KINDS = [
  { value: "department", label: m("Department") },
  { value: "team", label: m("Team") },
  { value: "class", label: m("Class") },
  { value: "year", label: m("Year group") },
];

export const groupKind = (kind: string) =>
  t(GROUP_KINDS.find((k) => k.value === kind)?.label ?? kind);

export const apiOf = (p: Portal) => `/api/orgs/${p.org.id}`;

export const baseOf = (p: Portal) => `/org/${p.org.slug}`;

export const isTrust = (p: Portal) => p.org.kind === "trust";

export function OrgPage(props: PropsWithChildren<PageProps & OrgBase>) {
  const { portal } = props;
  const base = baseOf(portal);
  const item = (path: string, label: string, icon: IconName, more?: Partial<NavItem>): NavItem => ({
    href: `${base}${path}`,
    label,
    icon,
    deep: path !== "",
    ...more,
  });
  const people = [
    item("/people", t("People"), "users", { dock: true }),
    item("/groups", t("Groups"), "list", { dock: portal.role === "manager" }),
  ];
  const groups =
    portal.role === "manager"
      ? [{ items: [people[1]!] }]
      : [
          {
            items: [
              item("", t("Overview"), "home", { dock: true }),
              ...people,
              item("/tools", t("Tools"), "apps", { dock: true }),
              item("/requests", t("Requests"), "mail", { count: props.waiting }),
              ...(props.billing ? [item("/billing", t("Billing"), "card")] : []),
              ...(isTrust(portal) ? [item("/schools", t("Schools"), "building")] : []),
            ],
          },
          {
            title: t("Set up"),
            items: [
              item("/domains", t("Domains"), "globe"),
              item("/security", t("Sign-in rules"), "shield"),
              item("/sign-on", t("Single sign-on"), "key"),
              item("/directory", t("Directory"), "download"),
              item("/branding", t("Branding"), "palette"),
              item("/settings", t("Settings"), "edit"),
              item("/history", t("History"), "clock"),
            ],
          },
        ];
  const name = portal.settings.displayName ?? portal.org.name;
  return (
    <Shell
      {...props}
      groups={groups}
      navLabel={t("Organisation")}
      home
      theme={portal.settings.colour}
      banner={
        portal.trust ? (
          <Note>
            {t`You are here through ${(<a href={`/org/${portal.trust.slug}/schools`}>{portal.trust.name}</a>)}.`}
            {portal.manage ? null : <> {t("You can look, but not change anything.")}</>}
          </Note>
        ) : null
      }
      railTop={
        <div class="org-button">
          <Avatar name={name} image={props.logo} size="sm" square />
          <span>
            <strong>{name}</strong>
            <small>
              {portal.trust
                ? t("Through your trust")
                : portal.role === "manager"
                  ? t("Group manager")
                  : orgRole(portal.role)}
            </small>
          </span>
        </div>
      }
    />
  );
}

// ---- Overview

const DAY = 86_400_000;

export const daysTo = (iso: string) => Math.ceil((Date.parse(iso) - Date.now()) / DAY);

export function toolState(tool: ToolUse): { label: string; tone: Tone } {
  if (tool.status === "paused") return { label: t("Paused"), tone: "neutral" };
  if (tool.endsAt && daysTo(tool.endsAt) <= 0) {
    const last = Date.parse(tool.endsAt) + tool.graceDays * DAY;
    return last > Date.now()
      ? { label: t`Ended, works until ${ukDate(new Date(last))}`, tone: "danger" }
      : { label: t("Ended"), tone: "danger" };
  }
  if (tool.endsAt && daysTo(tool.endsAt) <= 30) {
    return { label: t`Ends in ${plural(daysTo(tool.endsAt), "day")}`, tone: "warn" };
  }
  return tool.status === "trial"
    ? { label: t("Trial"), tone: "info" }
    : { label: t("On"), tone: "ok" };
}

export function Seats({ tool }: { tool: ToolUse }) {
  if (tool.seats == null) return <>{t`${plural(tool.used, "person", "people")}, no limit`}</>;
  const state = seatState(tool.used, tool.seats);
  return (
    <span class="seats">
      <span>{t`${tool.used} of ${plural(tool.seats, "seat")}${state === "full" ? t(", full") : state === "over" ? t(", over") : ""}`}</span>
      <progress
        class={
          state === "ok" ? "progress" : `progress progress-${state === "low" ? "warn" : "danger"}`
        }
        max={Math.max(tool.seats, 1)}
        value={Math.min(tool.used, tool.seats)}
        aria-label={t`${tool.name} seats used`}
      />
    </span>
  );
}
