import { wrapAdminPage } from "./admin-client/wrap";
import { ADMIN_SHELL_BODY } from "./admin-client/shell";
import { ADMIN_HOME_BODY } from "./admin-client/home";
import { ADMIN_USERS_BODY } from "./admin-client/users";
import { ADMIN_USER_BODY } from "./admin-client/user";
import { ADMIN_INVITES_BODY } from "./admin-client/invites";
import { ADMIN_ROLES_BODY } from "./admin-client/roles";
import { ADMIN_ROLE_BODY } from "./admin-client/role";
import { ADMIN_DOMAINS_BODY } from "./admin-client/domains";
import { ADMIN_ORGS_BODY } from "./admin-client/orgs";
import { ADMIN_ORG_BODY } from "./admin-client/org";
import { ADMIN_ORG_NEW_BODY } from "./admin-client/org-new";
import { ADMIN_AUDIT_BODY } from "./admin-client/audit";
import { ADMIN_EMAILS_BODY } from "./admin-client/emails";
import { ADMIN_KEYS_BODY } from "./admin-client/keys";
import { ADMIN_ONBOARDING_BODY } from "./admin-client/onboarding";

export const ADMIN_SHELL_JS = wrapAdminPage(ADMIN_SHELL_BODY);
export const ADMIN_HOME_JS = wrapAdminPage(ADMIN_HOME_BODY);
export const ADMIN_USERS_JS = wrapAdminPage(ADMIN_USERS_BODY);
export const ADMIN_USER_JS = wrapAdminPage(ADMIN_USER_BODY);
export const ADMIN_INVITES_JS = wrapAdminPage(ADMIN_INVITES_BODY);
export const ADMIN_ROLES_JS = wrapAdminPage(ADMIN_ROLES_BODY);
export const ADMIN_ROLE_JS = wrapAdminPage(ADMIN_ROLE_BODY);
export const ADMIN_DOMAINS_JS = wrapAdminPage(ADMIN_DOMAINS_BODY);
export const ADMIN_ORGS_JS = wrapAdminPage(ADMIN_ORGS_BODY);
export const ADMIN_ORG_JS = wrapAdminPage(ADMIN_ORG_BODY);
export const ADMIN_ORG_NEW_JS = wrapAdminPage(ADMIN_ORG_NEW_BODY);
export const ADMIN_AUDIT_JS = wrapAdminPage(ADMIN_AUDIT_BODY);
export const ADMIN_EMAILS_JS = wrapAdminPage(ADMIN_EMAILS_BODY);
export const ADMIN_KEYS_JS = wrapAdminPage(ADMIN_KEYS_BODY);
export const ADMIN_ONBOARDING_JS = wrapAdminPage(ADMIN_ONBOARDING_BODY);

export const ADMIN_PAGE_SCRIPTS: Record<string, string> = {
  "/assets/admin-shell.js": ADMIN_SHELL_JS,
  "/assets/admin-home.js": ADMIN_HOME_JS,
  "/assets/admin-users.js": ADMIN_USERS_JS,
  "/assets/admin-user.js": ADMIN_USER_JS,
  "/assets/admin-invites.js": ADMIN_INVITES_JS,
  "/assets/admin-roles.js": ADMIN_ROLES_JS,
  "/assets/admin-role.js": ADMIN_ROLE_JS,
  "/assets/admin-domains.js": ADMIN_DOMAINS_JS,
  "/assets/admin-orgs.js": ADMIN_ORGS_JS,
  "/assets/admin-org.js": ADMIN_ORG_JS,
  "/assets/admin-org-new.js": ADMIN_ORG_NEW_JS,
  "/assets/admin-audit.js": ADMIN_AUDIT_JS,
  "/assets/admin-emails.js": ADMIN_EMAILS_JS,
  "/assets/admin-keys.js": ADMIN_KEYS_JS,
  "/assets/admin-onboarding.js": ADMIN_ONBOARDING_JS,
};

/** Combined admin scripts for tests and the legacy /assets/admin.js URL. */
export const ADMIN_JS = Object.values(ADMIN_PAGE_SCRIPTS).join("\n");
