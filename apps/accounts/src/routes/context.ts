import type { Context, Hono } from "hono";
import type { Deps } from "../app";
import type { AuthErrorCopy } from "../error-copy";
import type { LauncherApp, LauncherAudience } from "../apps";
import type { EffectivePermissions } from "../rbac";
import type { Env } from "../env";
import type { MfaStatus } from "../mfa";
import type { Site } from "../ui/document";
import type { AuthContext } from "../pages/auth";
import type { Viewer } from "../viewer";

export type AppEnv = { Bindings: Env };
export type Ctx = Context<AppEnv>;
export type App = Hono<AppEnv>;
export type Html = { toString(): string | Promise<string> };

/** What createApp shares with each group of routes. */
export interface Shared {
  deps: Deps;
  site: (c: Ctx) => Site;
  /** Sends a page that must never be cached. */
  send: (c: Ctx, html: Html, status?: number) => Response | Promise<Response>;
  errorPage: (
    c: Ctx,
    code: string,
    status?: number,
    extra?: { token?: string; reference?: string; copy?: AuthErrorCopy },
  ) => Response | Promise<Response>;
  selfAccess: (
    env: Env,
    user: { id: string; email: string; role?: string | null },
  ) => Promise<{ effective: EffectivePermissions; mfa: MfaStatus }>;
  launcher: (
    env: Env,
    user: { id: string; email: string; name?: string | null; role?: string | null },
  ) => Promise<{
    apps: LauncherApp[];
    audience: LauncherAudience;
    organisationName: string | null;
    effective: EffectivePermissions;
  }>;
  /** The signed-in person and everything the frame around a page shows. Null: signed out. */
  viewer: (c: Ctx, own?: boolean) => Promise<Viewer | null>;
  /** What a signed-out page needs to know. */
  authContext: (c: Ctx, redirect: string) => AuthContext;
}
