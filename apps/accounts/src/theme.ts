import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { Env } from "./env";
import { parseThemePreference, type ThemePreference } from "./staff";

/** What this browser looks like before anyone signs in. Afterwards their profile decides. */
const THEME_COOKIE = "ls_theme";

type C = Context<{ Bindings: Env }>;

export const chosenTheme = (c: C): ThemePreference | undefined =>
  parseThemePreference(getCookie(c, THEME_COOKIE)) ?? undefined;

export function rememberTheme(c: C, theme: ThemePreference) {
  setCookie(c, THEME_COOKIE, theme, {
    path: "/",
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    maxAge: 60 * 60 * 24 * 365,
  });
}

/** The browser's own bar takes the colour of the page under it: --bg, or --rail-bg for staff. */
export const BAR_COLOURS = { light: "#f6f6f7", dark: "#070708", admin: "#0a0a0b" } as const;
