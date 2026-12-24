import { esc, field, employeeTypeField, ICONS, WORDMARK } from "./markup";

export const ADMIN_SECTIONS = [
  { id: "home", path: "/admin", title: "Admin Home", can: true, group: "home" },
  { id: "users", path: "/admin/users", title: "Users", can: "usersView", group: "people" },
  { id: "user", path: "/admin/users", title: "Person", can: "usersView", group: "people" },
  { id: "invites", path: "/admin/invites", title: "Invites", can: "invitesView", group: "people" },
  { id: "roles", path: "/admin/roles", title: "Roles and permissions", can: "rolesManage", group: "access" },
  { id: "role", path: "/admin/roles", title: "Role", can: "rolesManage", group: "access" },
  { id: "domains", path: "/admin/domains", title: "Domains", can: "domains", group: "access" },
  { id: "orgs", path: "/admin/orgs", title: "Organisations", can: "orgsView", group: "orgs" },
  { id: "org", path: "/admin/orgs", title: "Organisation", can: "orgsView", group: "orgs" },
  { id: "org-new", path: "/admin/orgs/new", title: "New organisation", can: "orgsManage", group: "orgs" },
  { id: "audit", path: "/admin/audit", title: "Audit log", can: "audit", group: "system" },
  { id: "emails", path: "/admin/emails", title: "Email log", can: "emailsView", group: "system" },
  { id: "keys", path: "/admin/keys", title: "API keys", can: "apiKeysManage", group: "system" },
  { id: "onboarding", path: "/admin/onboarding", title: "Onboarding", can: "onboardingManage", group: "system" },
] as const;

export type AdminSectionId = (typeof ADMIN_SECTIONS)[number]["id"];

export const HASH_REDIRECTS: Record<string, string> = {
  home: "/admin",
  users: "/admin/users",
  invites: "/admin/invites",
  roles: "/admin/roles",
  domains: "/admin/domains",
  orgs: "/admin/orgs",
  audit: "/admin/audit",
  emails: "/admin/emails",
  keys: "/admin/keys",
  onboarding: "/admin/onboarding",
  overrides: "/admin/users",
};

const SKELETON = `<div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>`.repeat(3);

function navLink(
  href: string,
  can: string | true,
  icon: string,
  label: string,
  classes: string,
  active: boolean,
) {
  const canAttr = can === true ? "" : ` data-can="${can}"`;
  const cls = [classes, active ? "is-active" : ""].filter(Boolean).join(" ");
  const classAttr = cls ? ` class="${cls}"` : "";
  const current = active ? ' aria-current="page"' : "";
  return `<a href="${href}"${classAttr}${current}${canAttr} data-tooltip="${esc(label)}">${icon}<span>${esc(label)}</span></a>`;
}

export function adminNav(section: string): string {
  const people = section === "users" || section === "user" || section === "invites";
  const access = section === "roles" || section === "role" || section === "domains";
  const orgs = section === "orgs" || section === "org" || section === "org-new";
  const system =
    section === "audit" || section === "emails" || section === "keys" || section === "onboarding";
  return `
  <nav class="dock" aria-label="Admin">
    <a class="rail-brand wordmark" href="/admin"><img class="mark" src="/brand/icon-192.png" width="22" height="22" alt="">LifeSmart<span>Accounts</span></a>
    ${navLink("/admin", true, ICONS.home, "Home", "", section === "home")}
    ${navLink("/admin/users", "usersView", ICONS.users, "Users", "", section === "users" || section === "user")}
    ${navLink("/admin/orgs", "orgsView", ICONS.globe, "Organisations", "", orgs)}
    <p class="nav-group rail-only">People</p>
    ${navLink("/admin/invites", "invitesView", ICONS.invites, "Invites", "rail-only nav-sub", section === "invites")}
    <p class="nav-group rail-only">Access</p>
    ${navLink("/admin/roles", "rolesManage", ICONS.roles, "Roles", "rail-only nav-sub", access && section !== "domains")}
    ${navLink("/admin/domains", "domains", ICONS.globe, "Domains", "rail-only nav-sub", section === "domains")}
    <p class="nav-group rail-only">System</p>
    ${navLink("/admin/audit", "audit", ICONS.list, "Audit log", "rail-only nav-sub", section === "audit")}
    ${navLink("/admin/emails", "emailsView", ICONS.mail, "Email log", "rail-only nav-sub", section === "emails")}
    ${navLink("/admin/keys", "apiKeysManage", ICONS.keys, "API keys", "rail-only nav-sub", section === "keys")}
    ${navLink("/admin/onboarding", "onboardingManage", ICONS.spark, "Onboarding", "rail-only nav-sub", section === "onboarding")}
    <a href="/" class="rail-only" data-tooltip="Your account">${ICONS.profile}<span>My account</span></a>
    <button type="button" id="dock-more" data-tooltip="More admin sections">${ICONS.more}<span>More</span></button>
  </nav>`;
}

function moreSheet(): string {
  return `
  <div id="more-sheet" class="sheet" role="dialog" aria-labelledby="h-more" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tooltip="Close" aria-label="Close">${ICONS.close}</button>
    <h2 id="h-more">More</h2>
    <nav class="list" aria-label="More admin sections">
      <p class="nav-group">People</p>
      <a href="/admin/users" data-can="usersView" class="item-card" data-close-sheet><span class="item-title">Users</span><span class="item-meta">Find a person</span></a>
      <a href="/admin/invites" data-can="invitesView" class="item-card" data-close-sheet><span class="item-title">Invites</span><span class="item-meta">Pending and sent invitations</span></a>
      <p class="nav-group">Access</p>
      <a href="/admin/roles" data-can="rolesManage" class="item-card" data-close-sheet><span class="item-title">Roles and permissions</span><span class="item-meta">Who can do what</span></a>
      <a href="/admin/domains" data-can="domains" class="item-card" data-close-sheet><span class="item-title">Domains</span><span class="item-meta">Allowed sign-up email domains</span></a>
      <p class="nav-group">Organisations</p>
      <a href="/admin/orgs" data-can="orgsView" class="item-card" data-close-sheet><span class="item-title">Organisations</span><span class="item-meta">Schools, businesses and their tools</span></a>
      <p class="nav-group">System</p>
      <a href="/admin/audit" data-can="audit" class="item-card" data-close-sheet><span class="item-title">Audit log</span><span class="item-meta">Recent admin actions</span></a>
      <a href="/admin/emails" data-can="emailsView" class="item-card" data-close-sheet><span class="item-title">Email log</span><span class="item-meta">Invites, confirmation, password reset</span></a>
      <a href="/admin/keys" data-can="apiKeysManage" class="item-card" data-close-sheet><span class="item-title">API keys</span><span class="item-meta">Analytics keys for every app</span></a>
      <a href="/admin/onboarding" data-can="onboardingManage" class="item-card" data-close-sheet><span class="item-title">Onboarding</span><span class="item-meta">Welcome email, checklist, invite reminders</span></a>
      <a href="/" class="item-card"><span class="item-title">My account</span><span class="item-meta">Profile, password, sign out</span></a>
    </nav>
  </div>`;
}

function confirmSheet(): string {
  return `
  <div id="sheet-backdrop" class="backdrop" hidden></div>
  <div id="confirm-sheet" class="sheet" role="dialog" aria-labelledby="confirm-title" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tooltip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="confirm-title">Confirm</h2>
    <p id="confirm-body" class="hint panel-hint"></p>
    <form id="confirm-form" class="invite-form" novalidate>
      <div id="confirm-reason-field" class="field" hidden>
        <label for="confirm-reason">Reason (optional)</label>
        <textarea id="confirm-reason" name="reason" rows="3" maxlength="200" placeholder="Shown in the audit log"></textarea>
      </div>
      <div class="sheet-actions confirm-actions">
        <button type="button" class="btn btn-secondary" data-close-sheet id="confirm-cancel" data-tooltip="Keep things as they are">Cancel</button>
        <button type="submit" class="btn btn-primary" id="confirm-submit" data-tooltip="Confirm this action">Confirm</button>
      </div>
    </form>
  </div>`;
}

function inviteSheet(): string {
  return `
  <div id="invite-sheet" class="sheet" role="dialog" aria-labelledby="h-invite-sheet" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet aria-label="Close">${ICONS.close}</button>
    <h2 id="h-invite-sheet">Invite someone</h2>
    <form id="invite-form" class="invite-form" novalidate>
      <div class="grid-2">
        ${field({ name: "inviteName", label: "Name", autocomplete: "name", required: false, autocapitalize: "words" })}
        ${field({ name: "inviteEmail", label: "Email", type: "email", autocomplete: "off" })}
        <div class="pair">
          ${field({ name: "inviteTitle", label: "Job title", autocomplete: "organization-title", required: false, autocapitalize: "words" })}
          ${employeeTypeField("inviteType", false)}
        </div>
      </div>
      <div class="field">
        <p class="label" id="invite-roles-label">Roles</p>
        <div id="invite-roles" class="role-chips" role="group" aria-labelledby="invite-roles-label">Loading roles…</div>
      </div>
      <div class="sheet-actions">
        <button type="submit" class="btn btn-primary">Send invite</button>
      </div>
    </form>
    <p class="hint small">They get a branded email with a link that works for 7 days. Resending makes a new link and stops the old one.</p>
  </div>`;
}

function homePanel(): string {
  return `
  <section id="home" class="panel is-current" aria-labelledby="h-home">
    <h2 id="h-home" class="panel-title">Overview</h2>
    <div class="stat-grid" id="home-stats"></div>
    <div class="home-block" data-can="invitesView">
      <div class="panel-head"><h3>Pending invites to chase</h3><a href="/admin/invites">See all</a></div>
      <div id="home-invites" class="card-list" aria-busy="true">${SKELETON}</div>
    </div>
    <div class="home-block" data-can="emailsView">
      <div class="panel-head"><h3>Bounced emails</h3><a href="/admin/emails">See all</a></div>
      <div id="home-emails" class="card-list" aria-busy="true">${SKELETON}</div>
    </div>
    <div class="home-block" data-can="usersView">
      <div class="panel-head"><h3>Users without roles</h3><a href="/admin/users">See all</a></div>
      <div id="home-noroles" class="card-list" aria-busy="true">${SKELETON}</div>
    </div>
  </section>`;
}

function usersPanel(): string {
  return `
  <section id="users" class="panel is-current" aria-labelledby="h-users">
    <h2 id="h-users" class="sr">Users</h2>
    <form id="user-search" class="filters" role="search">
      <div class="search-inline">
        <label for="f-q" class="sr">Search users</label>
        <input id="f-q" name="q" type="search" autocomplete="off" inputmode="search" enterkeyhint="search" placeholder="Search name or email" maxlength="254">
        <button type="button" id="f-q-clear" class="icon-btn search-clear" data-tooltip="Clear search" aria-label="Clear search" hidden>&times;</button>
        <button type="submit" class="icon-btn" data-tooltip="Search now" aria-label="Search">${ICONS.search}</button>
      </div>
      <div class="user-toolbar">
        <div class="chips" id="user-filters" role="toolbar" aria-label="Filter users">
          <button type="button" class="chip is-on" data-filter="all" data-tooltip="Show every person" aria-pressed="true">All</button>
          <button type="button" class="chip" data-filter="active" data-tooltip="Show active accounts" aria-pressed="false">Active</button>
          <button type="button" class="chip" data-filter="disabled" data-tooltip="Show disabled accounts" aria-pressed="false">Disabled</button>
        </div>
        <label for="f-sort" class="sr">Sort users</label>
        <select id="f-sort" class="sort-select" data-tooltip="Change sort order" aria-label="Sort users">
          <option value="newest">Newest</option>
          <option value="name">Name</option>
          <option value="last-active">Last active</option>
        </select>
        <button type="button" id="users-select-toggle" class="btn btn-outline btn-small" data-tooltip="Select several people" aria-pressed="false">Select</button>
      </div>
      <div class="user-extra-filters">
        <label class="sr" for="f-role">Role</label>
        <select id="f-role" class="filter-select" data-tooltip="Filter by role" aria-label="Filter by role">
          <option value="">Any role</option>
        </select>
        <label class="sr" for="f-type">Employee type</label>
        <select id="f-type" class="filter-select" data-tooltip="Filter by employee type" aria-label="Filter by employee type">
          <option value="">Any type</option>
          <option value="intern">Intern</option>
          <option value="full-time">Full-time</option>
          <option value="part-time">Part-time</option>
          <option value="fractional">Fractional</option>
          <option value="contractor">Contractor</option>
        </select>
        <label class="sr" for="f-org">Organisation</label>
        <select id="f-org" class="filter-select" data-tooltip="Filter by organisation" aria-label="Filter by organisation">
          <option value="">Any organisation</option>
        </select>
        <button type="button" id="f-unconfirmed" class="chip" data-tooltip="Only unconfirmed emails" aria-pressed="false">Unconfirmed</button>
      </div>
    </form>
    <div id="user-active-filters" class="chips filter-chips" hidden></div>
    <p id="user-count" class="hint user-count" aria-live="polite" hidden></p>
    <div id="users-bulk" class="users-bulk" hidden>
      <p id="users-bulk-count" class="hint">0 selected</p>
      <button type="button" id="users-bulk-disable" class="btn btn-outline btn-small" data-tooltip="Disable selected accounts">Disable</button>
      <button type="button" id="users-bulk-enable" class="btn btn-secondary btn-small" data-tooltip="Enable selected accounts">Enable</button>
      <button type="button" id="users-bulk-resend" class="btn btn-secondary btn-small" data-tooltip="Resend invite or confirmation">Resend</button>
      <button type="button" id="users-bulk-clear" class="btn btn-outline btn-small" data-tooltip="Clear the selection">Clear</button>
    </div>
    <div class="colhead" aria-hidden="true"><span></span><span>Person</span><span>Status</span></div>
    <div id="user-rows" class="card-list" aria-busy="true">${SKELETON}</div>
    <div id="users-sentinel" class="scroll-sentinel" aria-hidden="true"></div>
    <p class="users-foot"><button type="button" id="users-more" class="btn btn-outline" hidden>Load more</button><button type="button" id="users-top" class="btn btn-secondary btn-small" data-tooltip="Jump to the top of the list" hidden>Back to top</button></p>
  </section>
  <button type="button" class="fab" id="fab-invite" data-can="invitesSend" aria-label="Invite someone">${ICONS.plus}<span class="fab-label">Invite</span></button>
  <div id="user-actions-sheet" class="sheet" role="dialog" aria-labelledby="user-actions-title" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tooltip="Close" aria-label="Close">${ICONS.close}</button>
    <h2 id="user-actions-title">Actions</h2>
    <p id="user-actions-meta" class="hint panel-hint"></p>
    <div id="user-actions-body" class="sheet-actions stacked-actions"></div>
  </div>`;
}

function userPanel(): string {
  return `
  <section id="user-detail" class="panel is-current" aria-labelledby="h-user">
    <div class="panel-head">
      <a class="btn btn-secondary btn-small" href="/admin/users" data-tooltip="Back to people">All people</a>
      <h2 id="h-user">Person</h2>
    </div>
    <p class="hint" id="user-share" hidden></p>
    <div id="user-detail-body" aria-busy="true">${SKELETON}</div>
  </section>`;
}

function invitesPanel(): string {
  return `
  <section id="invites" class="panel is-current" aria-labelledby="h-invites-list">
    <div class="panel-head">
      <h2 id="h-invites-list">Invites</h2>
      <button type="button" class="btn btn-primary btn-small" id="open-invite" data-can="invitesSend" data-tooltip="Send an invitation">New invite</button>
    </div>
    <div class="chips" id="invite-filters" role="toolbar" aria-label="Filter invites">
      <button type="button" class="chip is-on" data-filter="all" aria-pressed="true">All</button>
      <button type="button" class="chip" data-filter="pending" aria-pressed="false">Pending</button>
      <button type="button" class="chip" data-filter="accepted" aria-pressed="false">Accepted</button>
      <button type="button" class="chip" data-filter="expired" aria-pressed="false">Expired</button>
      <button type="button" class="chip" data-filter="revoked" aria-pressed="false">Revoked</button>
    </div>
    <div class="colhead" aria-hidden="true"><span></span><span>Invitation</span><span>Status</span></div>
    <div id="invite-rows" class="card-list" aria-busy="true">${SKELETON}</div>
  </section>
  <button type="button" class="fab" id="fab-invite" data-can="invitesSend" aria-label="Invite someone">${ICONS.plus}<span class="fab-label">Invite</span></button>`;
}

function rolesPanel(): string {
  return `
  <section id="roles" class="panel is-current" aria-labelledby="h-roles">
    <div class="panel-head">
      <h2 id="h-roles">Roles and permissions</h2>
      <button type="button" class="btn btn-primary btn-small" id="open-role-create" data-can="rolesManage" data-tooltip="Create a role">New role</button>
    </div>
    <p class="hint panel-hint">A person can have more than one role. Per-person grants and denials (deny wins) are edited on each person. The Admin role always has every permission.</p>
    <div id="role-cards"><p class="muted">Loading…</p></div>
  </section>
  <div id="role-sheet" class="sheet" role="dialog" aria-labelledby="role-sheet-title" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet aria-label="Close">${ICONS.close}</button>
    <h2 id="role-sheet-title">New role</h2>
    <div id="role-sheet-body"></div>
  </div>`;
}

function rolePanel(): string {
  return `
  <section id="role-detail" class="panel is-current" aria-labelledby="h-role">
    <div class="panel-head">
      <a class="btn btn-secondary btn-small" href="/admin/roles" data-tooltip="Back to roles">All roles</a>
      <h2 id="h-role">Role</h2>
    </div>
    <div id="role-detail-body" aria-busy="true">${SKELETON}</div>
  </section>`;
}

function domainsPanel(): string {
  return `
  <section id="domains" class="panel is-current" aria-labelledby="h-domains">
    <div class="panel-head"><h2 id="h-domains">Allowed email domains</h2></div>
    <p class="hint panel-hint">Anyone with an email at these domains can create a staff account without an invite. A domain attached to an organisation does not: it belongs to that organisation.</p>
    <form id="domain-form" class="grid-form" novalidate>
      ${field({ name: "domain", label: "Domain", autocomplete: "off", hint: "e.g. school.org.uk", autocapitalize: "off", enterkeyhint: "next" })}
      ${field({ name: "note", label: "Note (optional)", autocomplete: "off", required: false })}
      <button type="submit" class="btn btn-secondary">Add domain</button>
    </form>
    <ul id="domain-rows" class="list"><li class="muted">Loading…</li></ul>
  </section>`;
}

function orgsPanel(): string {
  return `
  <section id="orgs" class="panel is-current" aria-labelledby="h-orgs" data-can="orgsView">
    <div class="panel-head">
      <h2 id="h-orgs">Organisations</h2>
      <a class="btn btn-primary btn-small" href="/admin/orgs/new" data-can="orgsManage" data-tooltip="Create an organisation">New organisation</a>
    </div>
    <p class="hint panel-hint">Schools, businesses and partners. Their people only receive the tools you turn on for that organisation. A trust does not inherit a school's tools.</p>
    <div id="org-list" class="card-list">${SKELETON}</div>
  </section>`;
}

function orgPanel(tab: string): string {
  const t = (id: string, label: string) =>
    `<a class="chip${tab === id ? " is-on" : ""}" href="?tab=${id}" aria-pressed="${tab === id ? "true" : "false"}">${label}</a>`;
  return `
  <section id="org-detail" class="panel is-current" aria-labelledby="h-org">
    <div class="panel-head">
      <a class="btn btn-secondary btn-small" href="/admin/orgs" data-tooltip="Back to organisations">All organisations</a>
      <h2 id="h-org">Organisation</h2>
    </div>
    <p class="hint" id="org-meta"></p>
    <div class="chips org-tabs" role="tablist" aria-label="Organisation">
      ${t("members", "Members")}
      ${t("domains", "Domains")}
      ${t("tools", "Tools and seats")}
      ${t("support", "Support")}
    </div>
    <div id="org-detail-body" aria-busy="true">${SKELETON}</div>
  </section>`;
}

function orgNewPanel(): string {
  return `
  <section id="org-new" class="panel is-current" aria-labelledby="h-org-new">
    <div class="panel-head">
      <a class="btn btn-secondary btn-small" href="/admin/orgs" data-tooltip="Cancel">All organisations</a>
      <h2 id="h-org-new">New organisation</h2>
    </div>
    <p class="hint panel-hint" id="org-wizard-step">Step 1 of 3: Organisation</p>
    <form id="org-create" class="org-form org-wizard" novalidate>
      <section class="form-block wizard-step" data-step="1">
        <h3>Organisation</h3>
        ${field({ name: "orgName", label: "Name", autocomplete: "organization", autocapitalize: "words" })}
        <div class="field">
          <label for="org-kind">Kind</label>
          <select id="org-kind" name="orgKind" required>
            <option value="school">School</option>
            <option value="trust">Trust</option>
            <option value="business">Business</option>
            <option value="charity">Charity</option>
            <option value="partner">Partner</option>
          </select>
        </div>
        <div class="field">
          <label for="org-parent">Parent organisation</label>
          <select id="org-parent" name="orgParent"><option value="">None</option></select>
          <p class="hint">A parent only groups organisations. It does not share tools.</p>
        </div>
        ${field({ name: "orgCountry", label: "Country", required: false, autocomplete: "country-name" })}
      </section>
      <section class="form-block wizard-step" data-step="2" hidden>
        <h3>Who can join</h3>
        <div class="field span-all">
          <label for="org-policy">Sign-up</label>
          <select id="org-policy" name="orgPolicy">
            <option value="invite">Invite only</option>
            <option value="domain">Anyone with an email at the domains below</option>
          </select>
        </div>
        <div class="span-all">${field({ name: "orgDomains", label: "Email domains", required: false, autocomplete: "off", hint: "Comma-separated, e.g. school.org.uk" })}</div>
        <h3>Tools</h3>
        <fieldset class="field span-all choice-set">
          <legend>Turn on the tools this organisation should have</legend>
          <div class="choices">
            <label class="choice"><input type="checkbox" name="orgTool" value="live"><span class="choice-face">LifeSmart.live</span></label>
            <label class="choice"><input type="checkbox" name="orgTool" value="financial-quiz"><span class="choice-face">Financial Quiz</span></label>
            <label class="choice"><input type="checkbox" name="orgTool" value="networth"><span class="choice-face">Net Worth</span></label>
            <label class="choice"><input type="checkbox" name="orgTool" value="home"><span class="choice-face">LifeSmart Home</span></label>
          </div>
        </fieldset>
        <div class="field">
          <label for="org-tool-status">Status</label>
          <select id="org-tool-status" name="orgToolStatus">
            <option value="active">Active</option>
            <option value="trial">Trial</option>
          </select>
        </div>
        ${field({ name: "orgSeats", label: "Seat cap", type: "number", required: false, hint: "Leave blank for no cap. Counts members and pending invites." })}
        <div class="span-all">${field({ name: "orgEnds", label: "End date", type: "date", required: false })}</div>
      </section>
      <section class="form-block wizard-step" data-step="3" hidden>
        <h3>First person</h3>
        <p class="hint">Optional. If they don't have an account yet, they get an invite.</p>
        ${field({ name: "orgFirstEmail", label: "Email", type: "email", required: false })}
        ${field({ name: "orgFirstName", label: "Name", required: false, autocomplete: "name" })}
        <div class="field">
          <label for="org-first-role">Their role</label>
          <select id="org-first-role" name="orgFirstRole">
            <option value="owner">Owner</option>
            <option value="admin">Admin</option>
            <option value="member">Member</option>
          </select>
        </div>
      </section>
      <div class="sheet-actions confirm-actions">
        <button type="button" class="btn btn-secondary" id="org-wizard-back" hidden>Back</button>
        <button type="button" class="btn btn-primary" id="org-wizard-next">Continue</button>
        <button type="submit" class="btn btn-primary" id="org-wizard-submit" hidden>Create organisation</button>
      </div>
    </form>
  </section>`;
}

function auditPanel(): string {
  return `
  <section id="audit" class="panel is-current" aria-labelledby="h-audit">
    <div class="panel-head">
      <h2 id="h-audit">Audit log</h2>
      <button type="button" id="refresh-audit" class="btn btn-secondary btn-small" data-tooltip="Reload the log">Refresh</button>
    </div>
    <div class="ptr" id="audit-ptr" aria-hidden="true">Release to refresh</div>
    <div class="colhead colhead-log" aria-hidden="true"><span>Action</span><span>When</span></div>
    <div id="audit-rows" class="card-list" aria-busy="true">${SKELETON}</div>
  </section>`;
}

function emailsPanel(): string {
  return `
  <section id="emails" class="panel is-current" aria-labelledby="h-emails">
    <div class="panel-head">
      <h2 id="h-emails">Email log</h2>
      <button type="button" id="refresh-emails" class="btn btn-secondary btn-small" data-tooltip="Update statuses from Resend">Refresh</button>
    </div>
    <p class="hint panel-hint">Every email this site sends. Pull or tap Refresh to update statuses from Resend.</p>
    <div class="ptr" id="email-ptr" aria-hidden="true">Release to refresh</div>
    <div class="chips" id="email-filters" role="toolbar" aria-label="Filter emails">
      <button type="button" class="chip is-on" data-filter="all" aria-pressed="true">All</button>
      <button type="button" class="chip" data-filter="delivered" aria-pressed="false">Delivered</button>
      <button type="button" class="chip" data-filter="delayed" aria-pressed="false">Delayed</button>
      <button type="button" class="chip" data-filter="sent" aria-pressed="false">Sent</button>
      <button type="button" class="chip" data-filter="bounced" aria-pressed="false">Bounced</button>
      <button type="button" class="chip" data-filter="failed" aria-pressed="false">Failed</button>
    </div>
    <div class="colhead colhead-log" aria-hidden="true"><span>Message</span><span>When</span></div>
    <div id="email-rows" class="card-list" aria-busy="true">${SKELETON}</div>
  </section>`;
}

function keysPanel(): string {
  return `
  <section id="keys" class="panel is-current" aria-labelledby="h-keys" data-can="apiKeysManage">
    <div class="panel-head">
      <h2 id="h-keys">API keys</h2>
      <button type="button" class="btn btn-primary btn-small" id="open-key-create" data-tooltip="Create an API key">New key</button>
    </div>
    <p class="hint panel-hint">Central Analytics API keys for every LifeSmart app. Hashes only are stored. Create and rotate show the secret once - copy it, then push with <code>npm run keys -- push</code>.</p>
    <div class="chips" id="key-app-filters" role="toolbar" aria-label="Filter by app"></div>
    <div class="colhead" aria-hidden="true"><span></span><span>Key</span><span>State</span></div>
    <div id="key-rows" class="card-list" aria-busy="true">${SKELETON}</div>
    <div class="home-block" style="margin-top:1.25rem">
      <div class="panel-head"><h3>Key audit</h3></div>
      <div id="key-audit-rows" class="card-list"></div>
    </div>
  </section>
  <div id="key-sheet" class="sheet" role="dialog" aria-labelledby="h-key-create" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet aria-label="Close">${ICONS.close}</button>
    <h2 id="h-key-create">New API key</h2>
    <form id="key-form" class="invite-form" novalidate>
      <div class="field">
        <label for="key-app">App</label>
        <select id="key-app" name="keyApp" required></select>
      </div>
      ${field({ name: "keyLabel", label: "Label", autocomplete: "off", required: false, hint: "e.g. analytics production" })}
      <div class="sheet-actions">
        <button type="submit" class="btn btn-primary">Create key</button>
      </div>
    </form>
    <div id="key-secret-box" class="hint" hidden>
      <p><strong>Copy this secret now.</strong> It will not be shown again.</p>
      <p><code id="key-secret-value" class="mono"></code></p>
      <button type="button" class="btn btn-secondary btn-small" id="copy-key-secret">Copy</button>
    </div>
  </div>`;
}

function onboardingPanel(): string {
  return `
  <section id="onboarding" class="panel is-current" aria-labelledby="h-onboarding" data-can="onboardingManage">
    <div class="panel-head"><h2 id="h-onboarding">Onboarding</h2></div>
    <p class="hint panel-hint">Global staff onboarding features. Turn each one on or off for everyone. Changes apply to new invites and first logins.</p>
    <form id="onboarding-form" class="onboarding-form" novalidate>
      <label class="check"><input type="checkbox" name="welcomeEmail" id="ob-welcomeEmail"><span>Welcome email when an invite is accepted</span></label>
      <label class="check"><input type="checkbox" name="checklist" id="ob-checklist"><span>First-login welcome checklist</span></label>
      <label class="check"><input type="checkbox" name="appsDirectory" id="ob-appsDirectory"><span>Apps you can access directory</span></label>
      <label class="check"><input type="checkbox" name="adminNotification" id="ob-adminNotification"><span>Email admins when an invite is accepted</span></label>
      <label class="check"><input type="checkbox" name="inviteReminders" id="ob-inviteReminders"><span>Reminders for pending invites</span></label>
      <label class="check"><input type="checkbox" name="inviteExpiry" id="ob-inviteExpiry"><span>Configurable invite expiry</span></label>
      <div class="field" id="ob-expiry-days-wrap">
        <label for="ob-inviteExpiryDays">Invite expiry (days)</label>
        <input id="ob-inviteExpiryDays" name="inviteExpiryDays" type="number" min="1" max="90" step="1" value="7">
      </div>
      <div class="field">
        <label for="ob-resource-links">Resource links (one per line: Label | https://…)</label>
        <textarea id="ob-resource-links" name="resourceLinks" rows="4" placeholder="Staff handbook | https://example.com/handbook"></textarea>
        <p class="hint">Shown in the welcome email and checklist.</p>
      </div>
      <div class="sheet-actions" style="margin-top:12px">
        <button type="submit" class="btn btn-primary">Save onboarding settings</button>
        <button type="button" class="btn btn-secondary" id="ob-test-welcome">Send me a test welcome email</button>
      </div>
      <p class="form-status" id="ob-status" role="status"></p>
    </form>
  </section>`;
}

export function adminPageScripts(section: string): string[] {
  const page: Record<string, string> = {
    home: "/assets/admin-home.js",
    users: "/assets/admin-users.js",
    user: "/assets/admin-user.js",
    invites: "/assets/admin-invites.js",
    roles: "/assets/admin-roles.js",
    role: "/assets/admin-role.js",
    domains: "/assets/admin-domains.js",
    orgs: "/assets/admin-orgs.js",
    org: "/assets/admin-org.js",
    "org-new": "/assets/admin-org-new.js",
    audit: "/assets/admin-audit.js",
    emails: "/assets/admin-emails.js",
    keys: "/assets/admin-keys.js",
    onboarding: "/assets/admin-onboarding.js",
  };
  return ["/assets/admin-shell.js", page[section] || "/assets/admin-home.js"];
}

export function adminBody(opts: {
  adminSection?: string;
  adminTitle?: string;
  adminEntityId?: string;
  adminOrgTab?: string;
}): string {
  const section = opts.adminSection || "home";
  const title = opts.adminTitle || "Home";
  const panels: Record<string, () => string> = {
    home: homePanel,
    users: usersPanel,
    user: userPanel,
    invites: invitesPanel,
    roles: rolesPanel,
    role: rolePanel,
    domains: domainsPanel,
    orgs: orgsPanel,
    org: () => orgPanel(opts.adminOrgTab || "members"),
    "org-new": orgNewPanel,
    audit: auditPanel,
    emails: emailsPanel,
    keys: keysPanel,
    onboarding: onboardingPanel,
  };
  const panel = (panels[section] || homePanel)();
  const sheets =
    confirmSheet() +
    moreSheet() +
    (section === "users" || section === "invites" || section === "home" ? inviteSheet() : "");
  return `
  <header class="app-bar">
    ${WORDMARK}
    <p class="app-title" id="admin-title">${esc(title)}</p>
    <button type="button" class="icon-btn" id="open-more" aria-haspopup="dialog" aria-controls="more-sheet" aria-label="More" data-tooltip="More admin sections">${ICONS.more}</button>
  </header>
  <p id="admin-status" class="toast" role="status" hidden></p>
  ${panel}
  ${adminNav(section)}
  ${sheets}`;
}
