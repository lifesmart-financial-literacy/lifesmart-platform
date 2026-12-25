import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

/** What a person might have set on their device, or be unable to do. */
const PAGES = [
  { as: null, paths: ["/sign-in", "/sign-up", "/forgot-password"] },
  { as: "priya@oakfield.example", paths: ["/", "/security", "/profile", "/access"] },
  {
    as: "owner@staff.example",
    paths: ["/admin", "/admin/users", "/admin/invites", "/admin/roles"],
  },
];
const eachPage = async (page: Page, check: (path: string) => Promise<void>) => {
  for (const { as, paths } of PAGES) {
    if (as) await signIn(page, as);
    for (const path of paths) {
      await page.goto(path);
      await check(path);
    }
  }
};

test("the keyboard reaches everything, and always shows where it is", async ({ page }) => {
  await eachPage(page, async (path) => {
    // Radio buttons share one stop, and the arrow keys move between them.
    const wanted = await page.evaluate(() => {
      const all = [
        ...document.querySelectorAll<HTMLElement>(
          "a[href], button, input, select, textarea, summary",
        ),
      ].filter(
        (el) =>
          el.checkVisibility({ visibilityProperty: true }) &&
          !el.matches(":disabled, [type=hidden], [type=radio], [tabindex='-1']") &&
          !el.closest("[inert]"),
      );
      all.forEach((el, i) => (el.dataset.stop = String(i)));
      return all.length;
    });
    const seen = new Set<string>();
    const unseen: string[] = [];
    for (let i = 0; i < wanted + 12 && seen.size < wanted; i++) {
      await page.keyboard.press("Tab");
      const at = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const ringed = (x: Element | null) =>
          x !== null && getComputedStyle(x).outlineStyle !== "none";
        // A hidden radio button or tick box draws its ring on the label beside it.
        const shown = ringed(el) || ringed(el.nextElementSibling);
        return { stop: el.dataset.stop, name: el.outerHTML.slice(0, 90), shown };
      });
      if (at.stop) seen.add(at.stop);
      if (at.stop && !at.shown) unseen.push(at.name);
    }
    expect.soft(unseen, `${path}: focus does not show`).toEqual([]);
    expect.soft(seen.size, `${path}: controls the Tab key reached`).toBe(wanted);
  });
});

test("wide text spacing and 200% zoom cut nothing off", async ({ page }) => {
  // A 1280px screen at 200%. The phone is narrower still.
  if ((page.viewportSize()?.width ?? 0) > 640)
    await page.setViewportSize({ width: 640, height: 450 });
  await eachPage(page, async (path) => {
    // The spacing WCAG 1.4.12 asks for.
    const cut = await page.evaluate(() => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important } p { margin-bottom: 2em !important }",
      );
      document.adoptedStyleSheets.push(sheet);
      const cut = [
        ...document.querySelectorAll<HTMLElement>("a, button, label, h1, h2, h3, p, .badge"),
      ]
        .filter((el) => el.checkVisibility() && !el.closest(".sr-only, .skip"))
        .filter((el) => {
          const style = getComputedStyle(el);
          return (
            style.overflow === "hidden" &&
            style.textOverflow !== "ellipsis" &&
            (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
          );
        })
        .map((el) => el.outerHTML.slice(0, 90));
      const extra = document.documentElement.scrollWidth - innerWidth;
      return extra > 0 ? [...cut, `page is ${extra}px too wide`] : cut;
    });
    expect.soft(cut, path).toEqual([]);
  });
});

test("Windows contrast themes still show what is chosen, and where labels end", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  await signIn(page, "owner@staff.example");
  await page.goto("/admin/users");
  const line = (selector: string) =>
    page
      .locator(`${selector} >> visible=true`)
      .first()
      .evaluate((el) => {
        const style = getComputedStyle(el);
        return style.borderTopStyle !== "none" || style.outlineStyle !== "none";
      });
  expect(await line(".badge")).toBe(true);
  expect(await line('[aria-current="page"]')).toBe(true);
});

test("a message is announced: its box is there before its words", async ({ page }) => {
  await signIn(page, "priya@oakfield.example");
  await page.goto("/profile");
  await page.evaluate(() => {
    const w = window as unknown as { heard: string[] };
    w.heard = [];
    new MutationObserver((changes) => {
      for (const { target, addedNodes } of changes) {
        if (!(target instanceof Element) || !target.matches("[role=status], [role=alert]"))
          continue;
        for (const node of addedNodes) w.heard.push(node.textContent ?? "");
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole("switch").or(page.getByRole("checkbox")).first().click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { heard: string[] }).heard.length))
    .toBeGreaterThan(0);
});
