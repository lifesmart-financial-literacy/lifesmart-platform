import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PERMISSION_KEYS,
  SYSTEM_ROLE_IDS,
  SYSTEM_ROLES,
} from "../../../packages/permissions/src/index";

// ensureSystemRoles runs on every sign-in and OIDC token request. Each query over Neon HTTP is
// a Worker subrequest (50 per request on the free plan), so the steady state must stay tiny.
// The fake below understands only the statements ensureSystemRoles sends.
type RoleRow = { id: string; name: string; description: string | null };
const db = { roles: new Map<string, RoleRow>(), perms: new Set<string>(), queries: [] as string[] };
const key = (role: string, perm: string) => `${role}\u0000${perm}`;

vi.mock("@neondatabase/serverless", () => ({
  neon: () => ({
    query: async (text: string, params: unknown[] = []) => {
      db.queries.push(text);
      const q = text.replace(/\s+/g, " ").trim();
      if (q.startsWith("SELECT r.id, r.name, r.description, rp.permission")) {
        const ids = params[0] as string[];
        const out: Record<string, unknown>[] = [];
        for (const id of ids) {
          const role = db.roles.get(id);
          if (!role) continue;
          const perms = [...db.perms]
            .filter((k) => k.startsWith(`${id}\u0000`))
            .map((k) => k.split("\u0000")[1]);
          if (!perms.length) out.push({ ...role, permission: null });
          for (const permission of perms) out.push({ ...role, permission });
        }
        return out;
      }
      if (q.startsWith("INSERT INTO role (")) {
        const [id, name, description] = params as [string, string, string | null];
        if (!db.roles.has(id)) db.roles.set(id, { id, name, description });
        return [];
      }
      if (q.startsWith("INSERT INTO role_permission")) {
        const [roleId, list] = params as [string, string[]];
        for (const p of list) db.perms.add(key(roleId, p));
        return [];
      }
      if (q.startsWith("DELETE FROM role_permission")) {
        const [roleId, keep] = params as [string, string[]];
        for (const k of [...db.perms]) {
          const [r, p = ""] = k.split("\u0000");
          if (r === roleId && !keep.includes(p)) db.perms.delete(k);
        }
        return [];
      }
      if (q.startsWith("UPDATE role SET name")) {
        const [id, name, description] = params as [string, string, string | null];
        db.roles.set(id, { id, name, description });
        return [];
      }
      throw new Error(`unexpected query: ${q}`);
    },
  }),
}));

const { neonAccessStore } = await import("../src/access");
const store = () =>
  neonAccessStore({
    DATABASE_URL: "postgres://fake",
    ACCOUNTS_URL: "https://accounts.test",
  } as never);

describe("neonAccessStore.ensureSystemRoles", () => {
  beforeEach(() => {
    db.roles.clear();
    db.perms.clear();
    db.queries.length = 0;
  });

  it("creates every system role with its permissions on an empty database", async () => {
    await store().ensureSystemRoles();
    for (const id of SYSTEM_ROLE_IDS) {
      expect(db.roles.has(id)).toBe(true);
      for (const p of SYSTEM_ROLES[id].permissions) expect(db.perms.has(key(id, p))).toBe(true);
    }
  });

  it("uses one query when everything is already in sync", async () => {
    await store().ensureSystemRoles();
    db.queries.length = 0;
    await store().ensureSystemRoles();
    expect(db.queries).toHaveLength(1);
  });

  it("brings admin and owner back to exactly the current catalogue in a few queries", async () => {
    await store().ensureSystemRoles();
    db.perms.delete(key("admin", PERMISSION_KEYS[0]!));
    db.perms.add(key("owner", "retired.permission"));
    db.queries.length = 0;
    await store().ensureSystemRoles();
    for (const id of ["admin", "owner"]) {
      const held = [...db.perms]
        .filter((k) => k.startsWith(`${id}\u0000`))
        .map((k) => k.split("\u0000")[1]);
      expect(held.sort()).toEqual([...PERMISSION_KEYS].sort());
    }
    expect(db.queries.length).toBeLessThanOrEqual(5);
  });

  it("adds catalogue keys that Intern lags behind (cafe.sessions.host)", async () => {
    await store().ensureSystemRoles();
    expect(SYSTEM_ROLES.intern.permissions).toContain("cafe.sessions.host");
    db.perms.delete(key("intern", "cafe.sessions.host"));
    db.perms.delete(key("staff", "cafe.sessions.host"));
    db.perms.delete(key("leadership", "cafe.sessions.host"));
    db.queries.length = 0;
    await store().ensureSystemRoles();
    for (const id of ["intern", "staff", "leadership"] as const) {
      expect(db.perms.has(key(id, "cafe.sessions.host"))).toBe(true);
      const held = [...db.perms]
        .filter((k) => k.startsWith(`${id}\u0000`))
        .map((k) => k.split("\u0000")[1]);
      expect(held.sort()).toEqual([...SYSTEM_ROLES[id].permissions].sort());
    }
  });

  it("stays far below the Worker subrequest limit even from scratch", async () => {
    await store().ensureSystemRoles();
    expect(db.queries.length).toBeLessThan(20);
  });
});
