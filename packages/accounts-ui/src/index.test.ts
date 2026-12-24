/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from "vitest";

// jsdom has no constructed style sheets.
vi.stubGlobal(
  "CSSStyleSheet",
  class {
    replaceSync() {}
  },
);
await import("./index.js");

const person = {
  user: { id: "u1", name: "Ada <b>", email: "ada@example.com", image: null, emailVerified: true },
  expiresAt: "2030-01-01T00:00:00.000Z",
  authenticated: true,
};
const orgs = [
  { id: "o1", name: "Oakfield", slug: "oakfield", role: "member" },
  { id: "o2", name: "Elm Park", slug: "elm-park", role: "admin" },
];
let calls: [string, RequestInit][] = [];
let host = 0;
/** A new address each time, because a session is asked for once per page. */
function mount(tag: string, answers: Record<string, () => Response>, attrs = "") {
  calls = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push([new URL(url).pathname, init]);
    return answers[new URL(url).pathname]!();
  });
  document.body.innerHTML = `<${tag} accounts="https://a${++host}.example" ${attrs}></${tag}>`;
  return document.body.firstElementChild as HTMLElement;
}
const text = (el: HTMLElement) => el.shadowRoot!.textContent!;
const link = (el: HTMLElement) => el.shadowRoot!.querySelector("a")!.href;
const session = (body: object, status = 200) => ({
  "/api/session": () => Response.json(body, { status }),
});

beforeEach(() => vi.unstubAllGlobals());

describe("lifesmart-sign-in", () => {
  it("comes back to this page, or uses the app's own route", () => {
    const back = encodeURIComponent(location.href);
    expect(link(mount("lifesmart-sign-in", {}))).toContain(`/sign-in?redirect=${back}`);
    expect(link(mount("lifesmart-sign-in", {}, 'href="/auth/start"'))).toMatch(/\/auth\/start$/);
  });
});

describe("lifesmart-account", () => {
  it("offers sign-in when signed out, and when accounts cannot be reached", async () => {
    const out = mount("lifesmart-account", session({ authenticated: false }, 401));
    await vi.waitFor(() => expect(text(out)).toBe("Sign in"));
    const down = mount("lifesmart-account", session({}, 503));
    await vi.waitFor(() => expect(text(down)).toBe("Sign in"));
  });

  it("shows the person, treats names as text, and tells the page", async () => {
    const el = mount("lifesmart-account", session(person));
    const heard = vi.fn();
    el.addEventListener("lifesmart-session", heard);
    await vi.waitFor(() => expect(text(el)).toContain("Ada <b>"));
    expect(el.shadowRoot!.querySelector("b")).toBeNull();
    expect(text(el)).not.toContain("Switch organisation");
    expect(heard.mock.calls[0]![0].detail.user.id).toBe("u1");
  });

  it("asks once for the whole page", async () => {
    const el = mount("lifesmart-account", session(person));
    document.body.append(el.cloneNode());
    await vi.waitFor(() => expect(text(el)).toContain("Ada"));
    expect(calls).toHaveLength(1);
  });

  it("switches organisation, and says when that fails", async () => {
    let status = 500;
    const el = mount("lifesmart-account", {
      ...session({ ...person, org: orgs[0], organisations: orgs }),
      "/api/me/active-org": () => Response.json(status === 200 ? { ok: true } : {}, { status }),
    });
    await vi.waitFor(() => expect(text(el)).toContain("Elm Park"));
    const pick = () =>
      [...el.shadowRoot!.querySelectorAll("button")].find((b) => b.textContent === "Elm Park")!;
    pick().click();
    await vi.waitFor(() => expect(text(el)).toContain("That did not work"));
    expect(pick().disabled).toBe(false);
    status = 200;
    const switched = vi.fn((e: Event) => e.preventDefault());
    el.addEventListener("lifesmart-organisation", switched);
    pick().click();
    await vi.waitFor(() => expect(switched).toHaveBeenCalled());
    const [, init] = calls.filter(([path]) => path === "/api/me/active-org").at(-1)!;
    expect(init).toMatchObject({ credentials: "include", body: '{"organisationId":"o2"}' });
  });

  it("closes on Escape and on a click elsewhere", async () => {
    const el = mount("lifesmart-account", session(person));
    await vi.waitFor(() => expect(text(el)).toContain("Ada"));
    const menu = el.shadowRoot!.querySelector("details")!;
    menu.open = true;
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(menu.open).toBe(false);
    menu.open = true;
    document.body.click();
    expect(menu.open).toBe(false);
  });
});

describe("lifesmart-no-access", () => {
  it("says why, and what to do next", () => {
    const show = (attrs: string) => text(mount("lifesmart-no-access", {}, `name="Quiz" ${attrs}`));
    expect(show('reason="sign-in"')).toContain("Sign in to open Quiz");
    expect(show('reason="no-tool"')).toContain("Your organisation does not have Quiz yet");
    expect(show("")).toContain("You cannot open Quiz");
  });
});
