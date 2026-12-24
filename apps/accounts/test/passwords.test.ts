import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { isBreached, weakness } from "../src/passwords";
import { usePgApp } from "./pg";
import { ACCOUNTS, json } from "./helpers";

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex").toUpperCase();
const breachedList = (password: string) => `0000000000000000000000000000000000A:3
${sha1(password).slice(5)}:52
`;

describe("password rules", () => {
  it("asks for length and variety, and nothing about character types", () => {
    expect(weakness("short", [])).toMatch(/12 characters/);
    expect(weakness("aaaaaaaaaaaaaa", [])).toMatch(/different characters/);
    expect(weakness("correct horse battery", [])).toBeNull();
  });

  it("rejects a name or address with a few characters added, not a long phrase using one", () => {
    expect(weakness("humphrey12345", ["Humphrey Jones"])).toMatch(/name or email/);
    expect(weakness("humphrey likes long walks", ["Humphrey Jones"])).toBeNull();
  });

  it("sends only five characters of the hash, and ignores padding rows", async () => {
    let asked = "";
    const answer = (body: string) =>
      (async (url: RequestInfo | URL) => {
        asked = String(url);
        return new Response(body);
      }) as typeof fetch;
    const password = "password password";
    expect(await isBreached(password, answer(breachedList(password)))).toBe(true);
    expect(asked).toBe(`https://api.pwnedpasswords.com/range/${sha1(password).slice(0, 5)}`);
    expect(await isBreached(password, answer(`${sha1(password).slice(5)}:0`))).toBe(false);
  });

  it("lets people carry on when the breach service is down", async () => {
    const down = (async () => new Response("", { status: 503 })) as typeof fetch;
    expect(await isBreached("correct horse battery", down)).toBe(false);
  });
});

describe("password rules on the real endpoints", () => {
  const t = usePgApp();
  const breach = (password: string) =>
    t.onFetch((url) =>
      url.startsWith("https://api.pwnedpasswords.com/")
        ? new Response(breachedList(password))
        : null,
    );

  it("refuses a breached password at sign-up, change and reset", async () => {
    const bad = "password password";
    const ada = await t.person("ada@example.com");
    breach(bad);
    const signUp = await t.request(
      "/api/auth/sign-up/email",
      json({ email: "new@example.com", password: bad, name: "New" }),
    );
    expect(signUp.status).toBe(400);
    expect(await signUp.json()).toMatchObject({ code: "PASSWORD_COMPROMISED", field: "password" });

    const change = await ada.post("/api/auth/change-password", {
      currentPassword: ada.password,
      newPassword: bad,
    });
    expect(await change.json()).toMatchObject({
      code: "PASSWORD_COMPROMISED",
      field: "newPassword",
    });

    await t.request(
      "/api/auth/request-password-reset",
      json({ email: ada.email, redirectTo: `${ACCOUNTS}/reset-password` }),
    );
    // Sent after the answer, so how long it takes says nothing about who has an account.
    const mail = await vi.waitFor(() => {
      const found = t.mails.find((m) => m.subject.includes("Reset"));
      if (!found) throw new Error("No reset email yet");
      return found;
    });
    const token = /reset-password\/([^?\s]+)/.exec(mail.text)![1];
    const reset = await t.request("/api/auth/reset-password", json({ newPassword: bad, token }));
    expect(await reset.json()).toMatchObject({ code: "PASSWORD_COMPROMISED" });
    // The link was not used up by the refusal.
    const again = await t.request(
      "/api/auth/reset-password",
      json({ newPassword: "a much better phrase", token }),
    );
    expect(again.status).toBe(200);
  });

  it("knows the signed-in person's own name when they change it", async () => {
    const p = await t.person("rosalind@example.com", { name: "Rosalind" });
    const res = await p.post("/api/auth/change-password", {
      currentPassword: p.password,
      newPassword: "rosalind2024",
    });
    expect(await res.json()).toMatchObject({ code: "PASSWORD_WEAK" });
  });
});
