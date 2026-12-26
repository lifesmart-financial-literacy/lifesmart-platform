import type { Child, PropsWithChildren } from "hono/jsx";
import { t } from "../../i18n";
import { isDeveloperEmail } from "../../mcp/guard";
import { ACCESS_LEVELS, isAccessLevelId } from "../../rbac";
import type { Site } from "../../ui/document";
import type { IconName } from "../../ui/icons";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  Dialog,
  Field,
  Form,
  Menu,
  MenuItem,
  TextArea,
  Time,
} from "../../ui/kit";
import type { NavGroup, PageProps } from "../../ui/layout";
import { Shell } from "../../ui/layout";
import type { Viewer } from "../../viewer";

export interface SavedView {
  id: string;
  page: string;
  name: string;
  query: string;
}
export interface AdminBase {
  site: Site;
  viewer: Viewer;
  url: URL;
}

type Item = [href: string, label: string, icon: IconName, permission: string | null, dock?: true];
const NAV: [string | undefined, Item[]][] = [
  [
    undefined,
    [
      ["/admin", "Home", "home", null, true],
      ["/admin/insights", "Insights", "pulse", "accounts.audit.view"],
    ],
  ],
  [
    "People",
    [
      ["/admin/users", "People", "users", "accounts.users.view", true],
      ["/admin/invites", "Invitations", "mail", "accounts.invites.view"],
      ["/admin/support", "Support requests", "help", "accounts.support.manage"],
      ["/admin/roles", "Access levels", "access", "accounts.roles.manage"],
    ],
  ],
  [
    "Organisations",
    [
      ["/admin/orgs", "Organisations", "building", "accounts.orgs.view", true],
      ["/admin/requests", "Requests", "mail", "accounts.orgs.view"],
      ["/admin/billing", "Billing", "card", "accounts.orgs.view"],
      ["/admin/domains", "Sign-up domains", "globe", "accounts.domains.manage"],
    ],
  ],
  [
    "Platform",
    [
      ["/admin/clients", "Connected apps", "apps", "accounts.clients.manage"],
      ["/admin/keys", "API keys", "key", "api_keys.manage"],
      ["/admin/webhooks", "Webhooks", "link", "accounts.clients.manage"],
      ["/admin/api", "API reference", "code", null],
      ["/admin/mcp", "Developer MCP", "code", null],
      ["/admin/flags", "Feature flags", "flag", "accounts.platform.manage"],
      ["/admin/notices", "Notices", "bell", "accounts.platform.manage"],
    ],
  ],
  [
    "Records",
    [
      ["/admin/audit", "Audit log", "list", "accounts.audit.view"],
      ["/admin/emails", "Email log", "mail", "accounts.email_log.view"],
      ["/admin/reviews", "Access reviews", "shield", "accounts.roles.manage"],
      ["/admin/data-requests", "Data requests", "user", "accounts.users.disable"],
      ["/admin/policies", "Policies", "privacy", "accounts.platform.manage"],
    ],
  ],
  [
    "Settings",
    [
      ["/admin/onboarding", "Onboarding", "rocket", "accounts.onboarding.manage"],
      ["/admin/templates", "Email wording", "edit", "accounts.platform.manage"],
      ["/admin/system", "System", "laptop", "accounts.audit.view"],
    ],
  ],
];

export function adminNav(viewer: Viewer): NavGroup[] {
  // Only a link. The page checks the account itself, and gives everybody else a 404.
  const developer = viewer.emailVerified && isDeveloperEmail(viewer.email);
  return NAV.map(([title, items]) => ({
    title,
    items: items
      .filter(([href, , , need]) => (href === "/admin/mcp" ? developer : !need || viewer.can(need)))
      .map(([href, label, icon, , dock]) => ({
        href,
        label,
        icon,
        dock,
        deep: href !== "/admin",
      })),
  })).filter((group) => group.items.length);
}

export function AdminPage(props: PropsWithChildren<PageProps>) {
  return (
    <Shell
      {...props}
      area="admin"
      groups={adminNav(props.viewer)}
      navLabel="Admin"
      search="/api/admin/search"
    />
  );
}

export function LevelBadge({ level }: { level: string | null }) {
  if (!level) return <span class="muted">None</span>;
  const strong = level === "owner" || level === "admin";
  return (
    <Badge tone={strong ? "info" : "neutral"}>
      {isAccessLevelId(level) ? ACCESS_LEVELS[level].name : level}
    </Badge>
  );
}

/** Filters worth keeping. Each person has their own. */
export function SavedViews({ views, url }: { views: SavedView[]; url: URL }) {
  const mine = views.filter((v) => v.page === url.pathname);
  return (
    <>
      <Menu label="Saved views">
        {mine.map((view) => (
          <MenuItem icon="star" href={`${view.page}${view.query ? `?${view.query}` : ""}`}>
            {view.name}
          </MenuItem>
        ))}
        <MenuItem icon="plus" opens="save-view">
          Save these filters
        </MenuItem>
        {mine.length ? (
          <MenuItem icon="edit" opens="manage-views">
            Manage views
          </MenuItem>
        ) : null}
      </Menu>
      <Dialog
        id="save-view"
        title="Save these filters"
        text="Opens this list the way it looks now. Only you see your views."
      >
        <Form
          action="/api/admin/views"
          payload={{ page: url.pathname }}
          done="View saved."
          attrs={{ "data-with-query": "query" }}
        >
          <Field name="name" id="view-name" label="Name" required maxlength={40} />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Save view
            </Button>
          </div>
        </Form>
      </Dialog>
      <Dialog id="manage-views" title="Your saved views">
        <ul class="rows">
          {mine.map((view) => (
            <li class="row">
              <span class="row-main strong">{view.name}</span>
              <ActionButton
                size="sm"
                variant="danger"
                action="/api/admin/views/remove"
                payload={{ id: view.id }}
                done={`Removed ${view.name}.`}
                label={`Remove ${view.name}`}
              >
                Remove
              </ActionButton>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  );
}

/** Downloads what the server sends back. `query`: also send the filters in the address bar. */
export function ExportButton(props: {
  action: string;
  children: Child;
  size?: "sm";
  payload?: Record<string, unknown>;
}) {
  return (
    <Button
      size={props.size}
      icon="download"
      attrs={{
        "data-export": props.action,
        "data-payload": props.payload ? JSON.stringify(props.payload) : undefined,
      }}
    >
      {props.children}
    </Button>
  );
}

export interface Records {
  notes: { id: string; author: string; mine: boolean; body: string; createdAt: string }[];
  tags: string[];
}

/** What staff write down about a person or an organisation. They never see it. */
export function NotesCard(
  props: Records & { kind: "users" | "orgs"; id: string; mayRemoveAny: boolean },
) {
  const base = `/api/admin/${props.kind}/${props.id}`;
  return (
    <Card id="notes" title="Notes and tags" text="Only LifeSmart staff can see these.">
      <div class="stack">
        {props.tags.length ? (
          <div class="cluster">
            {props.tags.map((tag) => (
              <ActionButton
                size="sm"
                icon="close"
                action={`${base}/tags`}
                payload={{ tag, remove: true }}
                done={`Removed ${tag}.`}
                label={`Remove tag ${tag}`}
              >
                {tag}
              </ActionButton>
            ))}
          </div>
        ) : null}
        <Form action={`${base}/tags`} done="Tag added.">
          <div class="toolbar">
            <Field
              name="tag"
              label="Add a tag"
              required
              maxlength={30}
              placeholder="pilot-school"
            />
            <Button type="submit">Add tag</Button>
          </div>
        </Form>
        <Form action={`${base}/notes`} done="Note added.">
          <TextArea name="body" id="note-body" label="Add a note" required maxlength={4000} />
          <div class="form-actions">
            <Button type="submit">Add note</Button>
          </div>
        </Form>
        {props.notes.length ? (
          <ul class="rows">
            {props.notes.map((note) => (
              <li class="row">
                <span class="row-main">
                  <span class="note-text">{note.body}</span>
                  <small>
                    {note.author}, <Time at={note.createdAt} />
                  </small>
                </span>
                {note.mine || props.mayRemoveAny ? (
                  <ActionButton
                    size="sm"
                    variant="quiet"
                    action={`${base}/notes/remove`}
                    payload={{ id: note.id }}
                    done="Note removed."
                    label={`Remove the note by ${note.author}`}
                  >
                    Remove
                  </ActionButton>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Card>
  );
}

/** Shows a secret once, after an action returns one. Closing it moves on. */
export function SecretDialog({ title, text }: { title: string; text: string }) {
  return (
    <Dialog id="secret-dialog" title={title} text={text}>
      <div class="copy">
        <code data-secret-value />
        <button class="btn btn-sm" type="button" data-copy="" aria-label={t("Copy the secret")}>
          <span class="btn-label">{t("Copy")}</span>
        </button>
      </div>
      <div class="form-actions">
        <Button variant="primary" attrs={{ "data-close": true }}>
          {t("I have copied it")}
        </Button>
      </div>
    </Dialog>
  );
}
