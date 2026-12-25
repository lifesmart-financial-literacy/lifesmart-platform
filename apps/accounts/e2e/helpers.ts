import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, CDPSession, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { baseURL } from "../playwright.config";
import { LOCAL_PASSWORD } from "../local/password";

export const PASSWORD = LOCAL_PASSWORD;

/** An address nobody else in this run uses. */
export const freshEmail = (name = "person") =>
  `${name}-${Math.random().toString(36).slice(2, 10)}@visitor.example`;

/** The address the suite runs against, which Better Auth checks on every form post. */
const headers = { origin: baseURL };

/** `agreed`: what the form sends once its box is ticked. */
export async function signUp(
  page: Page,
  email = freshEmail(),
  name = "Ada Lovelace",
  agreed = true,
) {
  const res = await page.request.post("/api/auth/sign-up/email", {
    data: { email, name, password: PASSWORD },
    headers: agreed ? { ...headers, "x-lifesmart-agreed": "1" } : headers,
  });
  expect(res.ok(), await res.text()).toBe(true);
  return email;
}

export async function signIn(page: Page, email: string) {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email, password: PASSWORD },
    headers,
  });
  expect(res.ok(), await res.text()).toBe(true);
}

/** The newest email to this address, from the local inbox. */
export async function mailTo(request: APIRequestContext, email: string, subject: RegExp) {
  let found: { text: string; subject: string } | undefined;
  await expect
    .poll(async () => {
      const all = (await (await request.get("/local/mail")).json()) as {
        to: string[];
        subject: string;
        text: string;
      }[];
      found = all.find((m) => m.to.includes(email) && subject.test(m.subject));
      return Boolean(found);
    })
    .toBe(true);
  const link = /https?:\/\/\S+/.exec(found!.text)?.[0] ?? "";
  return { ...found!, link };
}

/** A device with a passkey reader that always says yes. */
export async function virtualPasskeys(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return cdp;
}

/** No accessibility violations or repeated ids, and nothing wider than the screen. */
export async function expectSound(page: Page) {
  // Halfway through a fade the colours are not the ones people read. Skeletons never finish.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity,
      ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const problems = violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
  // axe skips hidden dialogs, where a repeated id points a label at the wrong field.
  const repeated = await page.evaluate(() => {
    const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
    return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  });
  problems.push(...repeated.map((id) => `repeated id: ${id}`));
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (extra > 0) problems.push(`page is ${extra}px wider than the screen`);
  // Soft, so one run lists the problems on every page.
  expect.soft(problems, page.url()).toEqual([]);
}
