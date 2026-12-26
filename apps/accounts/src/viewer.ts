import { getCookie } from "hono/cookie";
import { useLanguage } from "./i18n";
import { alwaysEnglish, LANGUAGE_COOKIE, languagesOn, rememberLanguage } from "./i18n/choose";
import type { SessionAdapter } from "./sessions";
import { listUserSessions, sessionAdapter, openSessions, stillOpen } from "./sessions";
import type { StoredSession } from "./sessions";
import type { Ctx, Shared } from "./routes/context";
import { unseenEvents } from "./account/events";
import { getUserSettings, type UserSettings } from "./account/settings";
import { canOpenAccountsAdmin, hasKey } from "./rbac";
import type { MfaStatus } from "./mfa";
import type { StaffProfile } from "./staff";
import type { Auth } from "./auth";
import { loadBrands } from "./orgs/brand";
import type { Rules } from "./orgs/security";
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
  org: { id: string; slug: string; name: string; role: string; logo: string | null } | null;
  /** The colour of the organisation they are working in. */
  colour: string | null;
  /** Set by membership, for employees too. */
  organisationName: string | null;
  orgs: { id: string; name: string; slug: string; role: string; logo: string | null }[];
  /** Organisations' sign-in rules they are under. */
  rules: Rules | null;
  /** Set when they look after a group without being an admin. */
  managesGroups: boolean;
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
    const adapter = await sessionAdapter(auth);
    const [{ effective, mfa }, profile, settings, unseen, rows] = await Promise.all([
      selfAccess(c.env, user),
      deps.access(c.env).getStaffProfile(user.id),
      getUserSettings(sql, user.id),
      unseenEvents(sql, user.id),
      listUserSessions(adapter, user.id),
    ]);
    // Staff looking at someone's account keep reading in their own language.
    const speaks = languagesOn(c.env).find((code) => code === settings.language);
    if (speaks && !viewedBy && !alwaysEnglish(c.req.path)) {
      if (getCookie(c, LANGUAGE_COOKIE) !== speaks) rememberLanguage(c, speaks);
      useLanguage(speaks);
    }
    const ids = [effective.org?.id, ...effective.memberships.map((o) => o.id)];
    const [brands, managed] = await Promise.all([
      loadBrands(sql, [...new Set(ids.filter((id): id is string => Boolean(id)))]),
      effective.org?.role === "member"
        ? sql.query(
            `SELECT 1 AS yes FROM organisation_group_member
             WHERE organisation_id = $1 AND user_id = $2 AND manager LIMIT 1`,
            [effective.org.id, user.id],
          )
        : [],
    ]);
    const face = (o: { id: string; name: string; slug: string }) => ({
      id: o.id,
      slug: o.slug,
      name: brands.get(o.id)?.name ?? o.name,
      logo: brands.get(o.id)?.logo ?? null,
    });
    const permissions = effective.permissionsClaim ?? effective.permissions;
    const { live: sessions, adminPolicy } = await openSessions(
      adapter,
      user,
      effective,
      viewedBy ? undefined : { id: found.session.id, headers: c.req.raw.headers },
      rows,
    );
    if (!viewedBy && !stillOpen(sessions, found.session.id, c.req.raw.headers)) return null;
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
      isStaff: canOpenAccountsAdmin(effective.permissions),
      roleNames: effective.roles.map((r) => r.name),
      permissions,
      mfa,
      org: effective.org ? { ...face(effective.org), role: effective.org.role ?? "member" } : null,
      colour: brands.get(effective.org?.id ?? "")?.colour ?? null,
      organisationName: effective.organisationName,
      orgs: effective.memberships.map((o) => ({ ...face(o), role: o.role })),
      rules: effective.rules ?? null,
      managesGroups: managed.length > 0,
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
