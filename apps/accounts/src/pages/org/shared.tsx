import { Avatar, Note, type Tone } from "../../ui/kit";
import type { IconName } from "../../ui/icons";
import { type NavItem, ORG_ROLE_LABELS, type PageProps, Shell } from "../../ui/layout";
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
  { value: "department", label: "Department" },
  { value: "team", label: "Team" },
  { value: "class", label: "Class" },
  { value: "year", label: "Year group" },
];

export const groupKind = (kind: string) => GROUP_KINDS.find((k) => k.value === kind)?.label ?? kind;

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
    item("/people", "People", "users", { dock: true }),
    item("/groups", "Groups", "list", { dock: portal.role === "manager" }),
  ];
  const groups =
    portal.role === "manager"
      ? [{ items: [people[1]!] }]
      : [
          {
            items: [
              item("", "Overview", "home", { dock: true }),
              ...people,
              item("/tools", "Tools", "apps", { dock: true }),
              item("/requests", "Requests", "mail", { count: props.waiting }),
              ...(props.billing ? [item("/billing", "Billing", "card")] : []),
              ...(isTrust(portal) ? [item("/schools", "Schools", "building")] : []),
            ],
          },
          {
            title: "Set up",
            items: [
              item("/domains", "Domains", "globe"),
              item("/security", "Sign-in rules", "shield"),
              item("/sign-on", "Single sign-on", "key"),
              item("/directory", "Directory", "download"),
              item("/branding", "Branding", "palette"),
              item("/settings", "Settings", "edit"),
              item("/history", "History", "clock"),
            ],
          },
        ];
  const name = portal.settings.displayName ?? portal.org.name;
  return (
    <Shell
      {...props}
      groups={groups}
      navLabel="Organisation"
      home
      theme={portal.settings.colour}
      banner={
        portal.trust ? (
          <Note>
            You are here through{" "}
            <a href={`/org/${portal.trust.slug}/schools`}>{portal.trust.name}</a>.
            {portal.manage ? "" : " You can look, but not change anything."}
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
                ? "Through your trust"
                : portal.role === "manager"
                  ? "Group manager"
                  : ORG_ROLE_LABELS[portal.role]}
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

export function toolState(t: ToolUse): { label: string; tone: Tone } {
  if (t.status === "paused") return { label: "Paused", tone: "neutral" };
  if (t.endsAt && daysTo(t.endsAt) <= 0) {
    const last = Date.parse(t.endsAt) + t.graceDays * DAY;
    return last > Date.now()
      ? { label: `Ended, works until ${ukDate(new Date(last))}`, tone: "danger" }
      : { label: "Ended", tone: "danger" };
  }
  if (t.endsAt && daysTo(t.endsAt) <= 30) {
    return { label: `Ends in ${plural(daysTo(t.endsAt), "day")}`, tone: "warn" };
  }
  return t.status === "trial" ? { label: "Trial", tone: "info" } : { label: "On", tone: "ok" };
}

export function Seats({ tool }: { tool: ToolUse }) {
  if (tool.seats == null) return <>{plural(tool.used, "person", "people")}, no limit</>;
  const state = seatState(tool.used, tool.seats);
  return (
    <span class="seats">
      <span>
        {tool.used} of {plural(tool.seats, "seat")}
        {state === "full" ? ", full" : state === "over" ? ", over" : ""}
      </span>
      <progress
        class={
          state === "ok" ? "progress" : `progress progress-${state === "low" ? "warn" : "danger"}`
        }
        max={Math.max(tool.seats, 1)}
        value={Math.min(tool.used, tool.seats)}
        aria-label={`${tool.name} seats used`}
      />
    </span>
  );
}
