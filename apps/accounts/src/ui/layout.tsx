import { m, t } from "../i18n";
import type { Child, PropsWithChildren } from "hono/jsx";
import { noticesFor } from "../platform";
import type { Viewer } from "../viewer";
import { themePath } from "../orgs/brand";
import { ukDate, ukTime } from "./format";
import type { Site } from "./document";
import { Document, FooterLinks, LanguageSwitch, ThemeSwitch, Wordmark } from "./document";
import type { IconName } from "./icons";
import { Icon } from "./icons";
import { ActionButton, actionAttrs, Avatar, Button, Dialog } from "./kit";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  count?: number;
  /** Also current for addresses below this one. */
  deep?: boolean;
  /** In the phone dock as well. At most four. */
  dock?: boolean;
  /** A shorter name for the phone dock, where a long one would take two lines. */
  dockLabel?: string;
}
export interface NavGroup {
  title?: string;
  items: NavItem[];
}

const isCurrent = (item: NavItem, path: string) =>
  path === item.href ||
  (item.deep !== false && item.href !== "/" && path.startsWith(`${item.href}/`));

export const ORG_ROLE_LABELS: Record<string, string> = {
  owner: m("Owner"),
  admin: m("Admin"),
  member: m("Member"),
};
export const orgRole = (role: string) => t(ORG_ROLE_LABELS[role] ?? role);

/** Which organisation you are acting in. Always visible to members, a menu when there is a choice. */
export function OrgSwitch({ viewer }: { viewer: Viewer }) {
  const { org, orgs } = viewer;
  if (!org) return null;
  const face = (
    <>
      <Avatar name={org.name} image={org.logo} size="sm" square />
      <span>
        <strong>{org.name}</strong>
        <small>{orgRole(org.role)}</small>
      </span>
    </>
  );
  if (orgs.length < 2) return <div class="org-button">{face}</div>;
  return (
    <details class="org-switch" data-menu>
      <summary class="org-button" aria-label={t`Organisation: ${org.name}. Switch`}>
        {face}
        <Icon name="swap" />
      </summary>
      <div class="org-menu">
        {orgs.map((o) => (
          <button
            class="menu-item"
            type="button"
            aria-current={o.id === org.id ? "true" : undefined}
            {...actionAttrs({
              action: "/api/me/active-org",
              payload: { organisationId: o.id },
              done: t`You are now in ${o.name}.`,
            })}
          >
            <Avatar name={o.name} image={o.logo} size="sm" square />
            <span>
              {o.name}
              <small class="muted"> {orgRole(o.role)}</small>
            </span>
            {o.id === org.id ? <Icon name="check" /> : null}
          </button>
        ))}
      </div>
    </details>
  );
}

function NavLink({ item, path }: { item: NavItem; path: string }) {
  return (
    <a
      class="nav-link"
      href={item.href}
      data-label={item.label}
      aria-current={isCurrent(item, path) ? "page" : undefined}
    >
      <Icon name={item.icon} />
      {item.label}
      {item.count ? <span class="count">{item.count > 99 ? "99+" : item.count}</span> : null}
    </a>
  );
}

function Nav({ groups, path, label }: { groups: NavGroup[]; path: string; label: string }) {
  return (
    <nav aria-label={label}>
      {groups.map((group) => (
        <div class="nav-group">
          {group.title ? <p class="nav-title">{group.title}</p> : null}
          {group.items.map((item) => (
            <NavLink item={item} path={path} />
          ))}
        </div>
      ))}
    </nav>
  );
}

export interface PageProps {
  site: Site;
  viewer: Viewer;
  title: string;
  intro?: Child;
  /** Buttons opposite the page title. */
  actions?: Child;
  crumbs?: { href: string; label: string }[];
  /** Comfortable reading width for forms and settings. */
  narrow?: boolean;
  /** Above everything on the page. */
  banner?: Child;
}

function PageHead(props: PageProps) {
  return (
    <>
      {props.crumbs?.length ? (
        <nav class="crumbs" aria-label={t("Breadcrumb")}>
          <ol>
            {props.crumbs.map((crumb) => (
              <li>
                <a href={crumb.href}>{crumb.label}</a>
              </li>
            ))}
            <li aria-current="page">{props.title}</li>
          </ol>
        </nav>
      ) : null}
      <div class="page-head">
        <div>
          <h1>{props.title}</h1>
          {props.intro ? <p>{props.intro}</p> : null}
        </div>
        {props.actions ? <div class="page-actions">{props.actions}</div> : null}
      </div>
    </>
  );
}

export function Shell(
  props: PropsWithChildren<
    PageProps & {
      area?: "admin";
      groups: NavGroup[];
      navLabel: string;
      search?: string;
      railTop?: Child;
      /** The colour to use when it is not the viewer's own organisation's. */
      theme?: string | null;
      /** Under the pages: a way back to the person's own account. */
      home?: boolean;
    }
  >,
) {
  const { site, viewer, groups } = props;
  const path = site.path;
  const dock = groups.flatMap((g) => g.items).filter((i) => i.dock);
  return (
    <Document
      site={site}
      title={props.title}
      description={t`${props.title} for your LifeSmart account.`}
      script="app.js"
      area={props.area}
      search={props.search}
      theme={props.area ? undefined : themePath(props.theme ?? viewer.colour)}
      notices={noticesFor(site.notices, viewer)}
      prefs={{
        theme: viewer.profile.themePreference,
        accent: viewer.settings.accent,
        text: viewer.settings.textSize,
        contrast: viewer.settings.contrast,
        motion: viewer.settings.motion,
      }}
    >
      <div class="shell">
        <header class="topbar" id="topbar">
          <Wordmark admin={props.area === "admin"} />
          <button
            class="btn btn-icon btn-quiet"
            type="button"
            data-palette
            aria-label={t("Search pages")}
          >
            <Icon name="search" />
          </button>
          <ThemeSwitch site={site} />
          {props.area ? null : (
            <a class="btn btn-icon btn-quiet topbar-help" href="/help">
              <Icon name="help" />
              <span class="sr-only">{t("Help")}</span>
            </a>
          )}
          <a class="btn btn-icon btn-quiet" href="/security/activity">
            <Icon name="bell" />
            <span class="sr-only">{t("Activity")}</span>
            {viewer.unseen ? <span class="dot">{t`${viewer.unseen} new`}</span> : null}
          </a>
        </header>
        <aside class="rail" id="rail">
          <div class="rail-head">
            <Wordmark admin={props.area === "admin"} />
            <ThemeSwitch site={site} />
          </div>
          <button class="nav-search" type="button" data-palette>
            <Icon name="search" />
            {t("Search")}
            <kbd>Ctrl K</kbd>
          </button>
          {props.railTop}
          <Nav groups={groups} path={path} label={props.navLabel} />
          <div class="rail-foot">
            {props.area || props.home ? (
              <a class="nav-link" href="/" data-label={t("Your account")}>
                <Icon name="user" />
                {t("Your account")}
              </a>
            ) : null}
            <a class="nav-link" href="/profile">
              <Avatar name={viewer.name} email={viewer.email} image={viewer.image} size="sm" />
              <span class="truncate">{viewer.name || viewer.email}</span>
              <span class="sr-only">{t(", your profile")}</span>
            </a>
            <a
              class="nav-link"
              href="/sign-out"
              data-label={t("Sign out")}
              data-open="sign-out-dialog"
            >
              <Icon name="signout" />
              {t("Sign out")}
            </a>
          </div>
        </aside>
        <main class={props.narrow ? "main main-narrow" : "main"} id="main" tabindex={-1}>
          {viewer.viewedBy ? (
            <div class="viewing" role="status">
              <Icon name="users" />
              <p>{t`${(<strong>{t`You are viewing ${viewer.name || viewer.email}'s account.`}</strong>)} You cannot change anything. This ends at ${ukTime(viewer.viewedBy.until)}.`}</p>
              <ActionButton
                size="sm"
                action="/api/admin/view-as/stop"
                next={`/admin/users/${viewer.id}`}
              >
                {t("Stop viewing")}
              </ActionButton>
            </div>
          ) : null}
          {viewer.settings.deletesAt && !viewer.viewedBy ? (
            <div class="viewing" role="status">
              <Icon name="alert" />
              <p>
                <strong>{t`Your account will be deleted on ${ukDate(viewer.settings.deletesAt)}.`}</strong>
              </p>
              <ActionButton size="sm" action="/api/me/keep" done={t("Your account is staying.")}>
                {t("Keep my account")}
              </ActionButton>
            </div>
          ) : null}
          {props.banner}
          <PageHead {...props} />
          {props.children}
          <footer class="foot">
            <FooterLinks site={site} help="/help" />
            <a href={`/help?topic=problem&from=${encodeURIComponent(path)}#contact`}>
              {t("Report a problem")}
            </a>
            {props.area ? null : <LanguageSwitch site={site} />}
            <button class="foot-keys" type="button" data-shortcuts>
              {t("Keyboard shortcuts")}
            </button>
          </footer>
        </main>
        <nav class="dock" id="dock" aria-label={t`${props.navLabel}, main pages`}>
          {dock.map((item) => (
            <a
              href={item.href}
              aria-current={isCurrent(item, path) ? "page" : undefined}
              data-label={item.label}
            >
              <Icon name={item.icon} />
              {item.dockLabel ?? item.label}
            </a>
          ))}
          <button type="button" data-open="more-menu" aria-haspopup="dialog">
            <Icon name="more" />
            {t("More")}
          </button>
        </nav>
      </div>
      <dialog class="dialog" id="more-menu" aria-labelledby="more-menu-title">
        <div class="dialog-head">
          <h2 id="more-menu-title">{t("Go to")}</h2>
          <button class="btn btn-icon btn-quiet" type="button" data-close aria-label={t("Close")}>
            <Icon name="close" />
          </button>
        </div>
        <div class="dialog-body more-menu">
          {props.railTop}
          <Nav groups={groups} path={path} label={t("All pages")} />
          {props.area || props.home ? (
            <a class="nav-link" href="/">
              <Icon name="user" />
              {t("Your account")}
            </a>
          ) : null}
          <a class="nav-link" href="/sign-out" data-open="sign-out-dialog">
            <Icon name="signout" />
            {t("Sign out")}
          </a>
        </div>
      </dialog>
      <Dialog
        id="sign-out-dialog"
        title={t("Sign out")}
        text={t("Sign out of just this browser, or everywhere you are signed in.")}
      >
        <div class="stack-sm">
          <Button variant="primary" block href="/sign-out">
            {t("Sign out here")}
          </Button>
          <ActionButton block action="/api/me/sessions/revoke-others" next="/sign-out">
            {t("Sign out everywhere")}
          </ActionButton>
        </div>
      </Dialog>
    </Document>
  );
}

const canRunOrg = (viewer: Viewer) => viewer.org?.role === "owner" || viewer.org?.role === "admin";

/** A page in someone's own account. */
export function AccountPage(props: PropsWithChildren<PageProps>) {
  const { viewer } = props;
  const groups: NavGroup[] = [
    {
      items: [
        { href: "/", label: t("Home"), icon: "home", dock: true },
        {
          href: "/security",
          label: t("Security"),
          icon: "shield",
          count: viewer.unseen,
          dock: true,
        },
        { href: "/profile", label: t("Profile"), icon: "user", dock: true },
        { href: "/privacy", label: t("Privacy"), icon: "privacy" },
        { href: "/access", label: t("Access"), icon: "access" },
        { href: "/help", label: t("Help"), icon: "help" },
      ],
    },
  ];
  const run: NavItem[] = [];
  if (canRunOrg(viewer) || viewer.managesGroups) {
    run.push({
      href: "/org",
      label: viewer.org!.name,
      icon: "building",
      dock: true,
      dockLabel: t("Manage"),
    });
  }
  if (viewer.isStaff)
    run.push({ href: "/admin", label: t("Admin console"), icon: "users", dock: true });
  if (run.length) groups.push({ title: t("Manage"), items: run });
  return (
    <Shell
      {...props}
      groups={groups}
      navLabel={t("Account")}
      railTop={<OrgSwitch viewer={viewer} />}
    />
  );
}
