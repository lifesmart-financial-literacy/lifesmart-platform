import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BAR_COLOURS } from "../src/theme";
import { ACCOUNTS } from "./helpers";
import { usePgApp } from "./pg";

const t = usePgApp();

const choose = (to: string, cookie = "", next = "/sign-in", origin = ACCOUNTS) =>
  t.request("/theme", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin, cookie },
    body: new URLSearchParams({ to, next }).toString(),
  });
const look = async (path: string, cookie = "") => {
  const html = await (await t.request(path, { headers: { cookie } })).text();
  return {
    theme: /data-theme="(\w+)"/.exec(html)?.[1],
    bars: [...html.matchAll(/name="theme-color" content="([^"]+)"/g)].map((x) => x[1]),
  };
};

describe("light and dark", () => {
  it("follows the device until someone chooses", async () => {
    expect(await look("/sign-in")).toEqual({
      theme: "system",
      bars: [BAR_COLOURS.light, BAR_COLOURS.dark],
    });
  });

  it("is remembered by the browser before signing in", async () => {
    const res = await choose("dark", "", "/sign-in?x=1");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/sign-in?x=1");
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/ls_theme=dark;.*HttpOnly/);
    expect(await look("/sign-in", cookie.split(";")[0])).toEqual({
      theme: "dark",
      bars: [BAR_COLOURS.dark],
    });
  });

  it("is saved with the account after signing in, wherever it is changed", async () => {
    const ada = await t.person("ada@theme.example");
    await choose("dark", ada.cookie, "/");
    expect((await look("/profile", ada.cookie)).theme).toBe("dark");
    const saved = await t.request("/api/profile/me", {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: ACCOUNTS, cookie: ada.cookie },
      body: JSON.stringify({ themePreference: "light" }),
    });
    expect(saved.headers.get("set-cookie")).toContain("ls_theme=light");
    expect((await look("/profile", ada.cookie)).theme).toBe("light");
  });

  it("ignores other values and other sites", async () => {
    expect((await choose("pink")).headers.get("set-cookie")).toBeNull();
    expect((await choose("dark", "", "https://evil.example/")).headers.get("location")).toBe("/");
    expect((await choose("dark", "", "/", "https://evil.example")).status).toBe(403);
  });

  it("gives the browser's bar the colour of the page under it", () => {
    const css = readFileSync("client/styles/theme.css", "utf8");
    const light = /:root\s*\{[\s\S]*?--bg:\s*(#[0-9a-f]{6})/i.exec(css)?.[1];
    const dark = /:root\[data-theme="dark"\]\s*\{[\s\S]*?--bg:\s*(#[0-9a-f]{6})/i.exec(css)?.[1];
    expect(BAR_COLOURS).toEqual({
      light,
      dark,
      admin: "#0a0a0b",
    });
  });
});
