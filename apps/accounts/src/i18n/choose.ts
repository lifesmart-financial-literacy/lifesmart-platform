import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { Env } from "../env";
import { isLanguage, type Language } from ".";

/** What this browser reads in. Someone signed in also has it saved with their account. */
export const LANGUAGE_COOKIE = "ls_language";

/** The languages people may choose here. English always works. */
export const languagesOn = (env: Env): Language[] => [
  "en",
  ...(env.LANGUAGES ?? "")
    .split(",")
    .map((code) => code.trim())
    .filter((code): code is Language => isLanguage(code) && code !== "en"),
];

/** LifeSmart's own console is only in English. */
export const alwaysEnglish = (path: string) => /^(\/api)?\/admin(\/|$)/.test(path);

/** Their choice, or else the first language their browser asks for that we have. */
export function chosenLanguage(c: Context<{ Bindings: Env }>): Language {
  const on = languagesOn(c.env);
  if (on.length === 1 || alwaysEnglish(c.req.path)) return "en";
  const asked = [
    getCookie(c, LANGUAGE_COOKIE),
    ...(c.req.header("accept-language") ?? "")
      .slice(0, 200)
      .split(",")
      .map((part) => part.trim().slice(0, 2).toLowerCase()),
  ];
  return on.find((code) => code === asked.find((a) => on.some((l) => l === a))) ?? "en";
}

export function rememberLanguage(c: Context, language: Language) {
  setCookie(c, LANGUAGE_COOKIE, language, {
    path: "/",
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    maxAge: 60 * 60 * 24 * 365,
  });
}
