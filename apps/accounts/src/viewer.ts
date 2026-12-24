import type { SessionAdapter } from "./sessions";
import {
  sessionAdapter,
  sessionPolicy,
  sweepIdleSessions,
  usesAdminSessionPolicy,
} from "./sessions";
import type { StoredSession } from "./sessions";
import type { Ctx, Shared } from "./routes/context";
import { unseenEvents } from "./account/events";
import { getUserSettings, type UserSettings } from "./account/settings";
import { canOpenAccountsAdmin, hasKey } from "./rbac";
import { isAdmin } from "./admin/context";
import type { MfaStatus } from "./mfa";
import type { StaffProfile } from "./staff";
import type { Auth } from "./auth";
import { currentViewAs } from "./admin/view-as";

export interface Viewer {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  /** Better Auth's own column: "admin" is the legacy superuser flag. */
  role: string | null;
  twoFactorEnabled: boolean;
  createdAt: string;
  principal: "employee" | "external";
  /** May open the LifeSmart staff console. */
  isStaff: boolean;
  roleNames: string[];
  permissions: string[];
  mfa: MfaStatus;
  org: { id: string; name: string; role: string } | null;
  /** Set by membership, for employees too. */
  organisationName: string | null;
  orgs: { id: string; name: string; slug: string; role: string }[];
  profile: StaffProfile;
  settings: UserSettings;
  unseen: number;
  session: { id: string; createdAt: Date | string };
  /** Live sessions, idle ones already ended. */
  sessions: StoredSession[];
  adminPolicy: boolean;
  auth: Auth;
  adapter: SessionAdapter;
  can: (key: string) => boolean;
  /** Set when a staff member is looking at this account. Nothing may be changed. */
  viewedBy: { id: string; email: string; name: string; until: string } | null;
}

export const loadViewer =
  ({ deps, selfAccess }: Pick<Shared, "deps" | "selfAccess">) =>
  async (c: Ctx, own = false): Promise<Viewer | null> => {
    const auth = deps.auth(c.env);
    const found = await auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    if (!found) return null;
    type User = typeof found.user & { role?: string | null; twoFactorEnabled?: boolean | null };
    let user = found.user as User;
    const sql = deps.sql(c.env);
    // Only the account pages: staff keep using the console as themselves.
    const looking =
      !own && !c.req.path.startsWith("/admin")
        ? await currentViewAs(sql, found.session, user.id)
        : null;
    let viewedBy: Viewer["viewedBy"] = null;
    if (looking) {
      const target = await (await auth.$context).internalAdapter.findUserById(looking.targetId);
      if (target) {
        viewedBy = {
          id: user.id,
          email: user.email,
          name: user.name || user.email,
          until: looking.expiresAt,
        };
        user = target as User;
      }
    }
    const [{ effective, mfa }, profile, settings, unseen, adapter] = await Promise.all([
      selfAccess(c.env, user),
      deps.access(c.env).getStaffProfile(user.id),
      getUserSettings(sql, user.id),
      unseenEvents(sql, user.id),
      sessionAdapter(auth),
    ]);
    const permissions = effective.permissionsClaim ?? effective.permissions;
    const adminPolicy = usesAdminSessionPolicy({ role: user.role, permissions });
    const sessions = await sweepIdleSessions(adapter, user.id, sessionPolicy(adminPolicy).idleSec);
    if (!viewedBy && !sessions.some((row) => row.id === found.session.id)) return null;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      image: user.image ?? null,
      role: user.role ?? null,
      twoFactorEnabled: Boolean(user.twoFactorEnabled),
      createdAt: new Date(user.createdAt).toISOString(),
      principal: effective.principal,
      isStaff: canOpenAccountsAdmin(
        effective.permissions,
        isAdmin(user) && mfa.state !== "blocked",
      ),
      roleNames: effective.roles.map((r) => r.name),
      permissions,
      mfa,
      org: effective.org
        ? { id: effective.org.id, name: effective.org.name, role: effective.org.role ?? "member" }
        : null,
      organisationName: effective.organisationName,
      orgs: effective.memberships,
      profile,
      settings,
      unseen,
      session: found.session,
      sessions,
      adminPolicy,
      auth,
      adapter,
      can: (key) => hasKey(permissions, key),
      viewedBy,
    };
  };
