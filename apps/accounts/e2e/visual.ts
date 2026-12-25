import { expect, test, type Page } from "@playwright/test";
import { TODAY } from "../playwright.visual.config";
import { ACCOUNT, ORGANISATION, RECORDS, SIGNED_OUT, STAFF } from "./pages";
import { signedIn } from "./visual-setup";

const nameOf = (path: string) =>
  (path.replace(/^\/|=/g, " ").trim() || "home").replace(/[^a-z0-9]+/gi, "-").toLowerCase();

async function look(page: Page, name: string) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Ids are new every time the sample data is made.
    for (const code of document.querySelectorAll("main code"))
      if (/^[\w-]{24,}$/.test(code.textContent ?? "")) code.textContent = "made-for-this-run";
  });
  // An email preview uses the reader's own fonts, which differ from machine to machine.
  const mask = [page.locator("iframe")];
  // Soft: it still fails, but the other tabs of a record are compared too.
  await expect.soft(page).toHaveScreenshot(`${name}.png`, { fullPage: true, mask });
}

// The browser works out "3 days ago" from its own clock.
test.beforeEach(({ page }) => page.clock.setFixedTime(TODAY));

function pictures(group: string, paths: string[]) {
  for (const path of paths) {
    const name = `${group}-${nameOf(path)}`;
    test(name, async ({ page }) => {
      await page.goto(path);
      await look(page, name);
    });
  }
}

pictures("out", SIGNED_OUT);

test.describe("Welsh", () => {
  test.use({ storageState: signedIn("priya"), locale: "cy-GB" });
  pictures("welsh", ["/", "/security", "/org/oakfield-academy/people"]);
});

test.describe("priya", () => {
  test.use({ storageState: signedIn("priya") });
  pictures("account", ACCOUNT);
  pictures("org", ORGANISATION);
});

test.describe("owner", () => {
  test.use({ storageState: signedIn("owner") });
  pictures("staff", STAFF);
  for (const [list, name] of RECORDS) {
    test(name, async ({ page }) => {
      test.slow();
      await page.goto(list);
      await page.getByRole("link", { name }).first().click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      const tabs = await page
        .locator(".tabs a")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href")!));
      for (const [i, href] of tabs.entries()) {
        await page.goto(href);
        await look(page, `record-${nameOf(name)}-${i + 1}`);
      }
    });
  }
});
