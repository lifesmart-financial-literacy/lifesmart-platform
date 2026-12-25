import { describe, expect, it } from "vitest";
import { ACCOUNTS } from "./helpers";
import { usePgApp } from "./pg";

const t = usePgApp({ LANGUAGES: "cy" });

const lang = async (res: Response) => /<html[^>]* lang="([^"]+)"/.exec(await res.text())?.[1];
const choose = (to: string, next = "/sign-in", extra: Record<string, string> = {}) =>
  t.request("/language", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin: ACCOUNTS,
      ...extra,
    },
    body: new URLSearchParams({ to, next }).toString(),
  });

describe("choosing a language", () => {
  it("changes the page, its words and the messages the browser says", async () => {
    const before = await (await t.request("/sign-in")).text();
    expect(before).toContain("Cymraeg");
    expect(before).not.toContain('id="messages"');

    const chosen = await choose("cy", "/sign-in?x=1");
    expect(chosen.status).toBe(303);
    expect(chosen.headers.get("location")).toBe("/sign-in?x=1");
    const cookie = chosen.headers.get("set-cookie")!;
    expect(cookie).toMatch(/ls_language=cy;.*HttpOnly/);

    const after = await (
      await t.request("/sign-in", { headers: { cookie: cookie.split(";")[0]! } })
    ).text();
    expect(after).toContain('lang="cy"');
    expect(after).toContain("Mewngofnodi");
    expect(after).toContain('id="messages"');
    expect(after).toContain(">English<");
  });

  it("starts with what the browser asks for", async () => {
    const ask = async (languages: string) =>
      lang(await t.request("/sign-in", { headers: { "accept-language": languages } }));
    expect(await ask("cy-GB,cy;q=0.9,en;q=0.8")).toBe("cy");
    expect(await ask("en-GB,en;q=0.9,cy;q=0.1")).toBe("en-GB");
    expect(await ask("fr,cy;q=0.5")).toBe("cy");
    expect(await ask("fr")).toBe("en-GB");
  });

  it("only takes languages we offer, from our own pages, and stays on this site", async () => {
    expect((await choose("xx")).headers.get("set-cookie")).toBeNull();
    expect((await choose("cy", "https://evil.example/")).headers.get("location")).toBe("/");
    expect((await choose("cy", "//evil.example/")).headers.get("location")).toBe("/");
    // What a browser sends from a plain form on our own page, and from one on another site.
    const form = { origin: "null", "sec-fetch-site": "same-origin" };
    expect((await choose("cy", "/", form)).status).toBe(303);
    const other = await choose("cy", "/", { ...form, "sec-fetch-site": "cross-site" });
    expect(other.status).toBe(403);
    expect(other.headers.get("set-cookie")).toBeNull();
  });

  it("is saved with the account, so it follows them to another device", async () => {
    const ada = await t.person("ada@visitor.example");
    expect(await lang(await ada.get("/profile"))).toBe("en-GB");
    expect((await ada.post("/api/me/display", { language: "cy" })).status).toBe(200);
    expect(await lang(await ada.get("/profile"))).toBe("cy");
    const refused = await ada.post("/api/me/display", { language: "xx" });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(await lang(await ada.get("/profile"))).toBe("cy");
  });

  it("answers in it too, but leaves emails and the staff console in English", async () => {
    const boss = await t.person("boss@staff.example", { roles: ["owner"] });
    expect((await boss.post("/api/me/display", { language: "cy" })).status).toBe(200);
    expect(await lang(await boss.get("/"))).toBe("cy");
    expect(await lang(await boss.get("/admin"))).toBe("en-GB");

    const res = await boss.post("/api/me/email", { newEmail: "not an address" });
    expect(await res.text()).toContain("Rhowch gyfeiriad e-bost dilys.");
    t.mails.length = 0;
    await t.request("/api/auth/request-password-reset", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ACCOUNTS,
        cookie: `${boss.cookie}; ls_language=cy`,
      },
      body: JSON.stringify({ email: "boss@staff.example" }),
    });
    await expect.poll(() => t.mails.length).toBe(1);
    expect(t.mails[0]!.subject).toMatch(/password/i);
  });
});

describe("where no other language is on", () => {
  it("offers none, and ignores a choice made elsewhere", async () => {
    const was = t.env.LANGUAGES;
    t.env.LANGUAGES = "";
    try {
      const page = await t.request("/sign-in", {
        headers: { cookie: "ls_language=cy", "accept-language": "cy" },
      });
      const html = await page.text();
      expect(html).toContain('lang="en-GB"');
      expect(html).not.toContain("Cymraeg");
      expect((await choose("cy")).headers.get("set-cookie")).toBeNull();
    } finally {
      t.env.LANGUAGES = was;
    }
  });
});
