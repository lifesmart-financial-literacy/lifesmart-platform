import { expect, test } from "@playwright/test";
import { expectSound, freshEmail, mailTo, signIn } from "./helpers";

const OWNER = "owner@staff.example";
const PAGES = [
  "/admin",
  "/admin/insights",
  "/admin/users",
  "/admin/invites",
  "/admin/roles",
  "/admin/support",
  "/admin/orgs",
  "/admin/orgs/new",
  "/admin/domains",
  "/admin/requests",
  "/admin/policies",
  "/admin/reviews",
  "/admin/audit",
  "/admin/emails",
  "/admin/emails?tab=delivery",
  "/admin/clients",
  "/admin/clients/networth",
  "/admin/keys",
  "/admin/webhooks",
  "/admin/api",
  "/admin/flags",
  "/admin/notices",
  "/admin/templates",
  "/admin/templates/invite",
  "/admin/onboarding",
  "/admin/system",
  "/admin/design",
];

for (const scheme of ["light", "dark"] as const) {
  for (const half of [0, 1]) {
    test(`staff pages are accessible and fit the screen in ${scheme}, part ${half + 1}`, async ({
      page,
    }) => {
      test.slow();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await signIn(page, OWNER);
      for (const path of PAGES.filter((_, i) => i % 2 === half)) {
        await test.step(path, async () => {
          await page.goto(path);
          await expectSound(page);
        });
      }
    });
  }
}

test("a person and an organisation have sound pages on every tab", async ({ page }) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page, OWNER);
  for (const [list, name] of [
    ["/admin/users?q=priya", "Priya Shah"],
    ["/admin/orgs?q=oakfield", "Oakfield Academy"],
  ] as const) {
    await page.goto(list);
    await page.getByRole("link", { name }).first().click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    const tabs = await page
      .locator(".tabs a")
      .evaluateAll((links) => links.map((a) => a.getAttribute("href")!));
    for (const href of tabs) {
      await test.step(href, async () => {
        await page.goto(href);
        await expectSound(page);
      });
    }
  }
});

test("invite someone, see them listed, then take it back", async ({ page }) => {
  const email = freshEmail("invitee");
  await signIn(page, OWNER);
  await page.goto("/admin/invites");
  const form = page.locator('form[data-action="/api/admin/invites"]');
  await form.getByLabel("Email").fill(email);
  await form.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("Invitation sent.")).toBeVisible();
  expect((await mailTo(page.request, email, /invited/i)).link).toContain("/invite");

  await page.goto(`/admin/invites?q=${encodeURIComponent(email)}`);
  await page
    .getByRole("button", { name: /Revoke/ })
    .first()
    .click();
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: /Revoke/ })
    .click();
  await expect(page.locator("table, .rows").getByText("Revoked").first()).toBeVisible();
});

test("pick several people, disable them, then undo", async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto("/admin/users?q=sample+person+4&sort=name");
  const boxes = page.locator("[data-select]");
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await expect(page.locator("[data-bulk-bar] [data-bulk-count]")).toHaveText("2 selected");
  await page.locator("[data-bulk-bar]").getByRole("button", { name: "Disable" }).click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  const reason = dialog.getByLabel(/reason|why/i);
  if (await reason.count()) await reason.first().fill("Testing");
  await dialog.getByRole("button", { name: /Disable/ }).click();
  await expect(page.getByText("2 people disabled.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("table").getByText("Disabled")).toHaveCount(0);
});

test("download the people a filter shows", async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto("/admin/users?q=priya");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export", exact: true }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/\.csv$/);
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString();
  expect(text).toContain("priya@oakfield.example");
  expect(text).not.toContain("tom@oakfield.example");
});

test("connect an app and see its secret once", async ({ page }) => {
  const id = `app-${Math.random().toString(36).slice(2, 8)}`;
  await signIn(page, OWNER);
  await page.goto("/admin/clients/new");
  await page.getByLabel("Name", { exact: true }).fill("Test App");
  await page.getByLabel("App id").fill(id);
  await page.getByLabel("After signing in").fill("https://app.example/callback");
  await page.getByRole("button", { name: "Connect app" }).click();
  const secret = page.locator("[data-secret-value]");
  await expect(secret).toBeVisible();
  const value = (await secret.textContent())!;
  expect(value.length).toBeGreaterThan(20);
  await page.getByRole("button", { name: "I have copied it" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/clients/${id}$`));
  expect(await page.content()).not.toContain(value);
});

test("edit an email and watch the preview follow", async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto("/admin/templates/support_request");
  if (!(await page.getByRole("button", { name: "Save wording" }).count())) {
    await page.goto("/admin/templates");
    await page.getByRole("link", { name: /Support reply/ }).click();
  }
  const frame = page.frameLocator("[data-preview-frame]");
  await page.getByLabel("Heading").fill("Here is your answer");
  await expect(frame.getByText("Here is your answer")).toBeVisible();
  await page.getByRole("button", { name: "Text only" }).click();
  await expect(page.locator("[data-preview-text]")).toContainText("Here is your answer");
});

test("view as someone, then stop", async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto("/admin/users?q=grace");
  await page.getByRole("link", { name: "Grace Okoro" }).click();
  await page.getByRole("button", { name: "View as" }).click();
  const dialog = page.locator("dialog[open]");
  await dialog.getByRole("textbox").fill("Checking her tools");
  await dialog.locator("button[type=submit]").click();
  await expect(page.getByText("You are viewing Grace Okoro's account.")).toBeVisible();
  await page.getByRole("button", { name: "Stop viewing" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Grace Okoro" })).toBeVisible();
});

test("limit an API key, add a webhook and try the API", async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto("/admin/keys");
  await page.getByRole("link", { name: "Weekly report" }).first().click();
  await page.getByLabel("Most requests a minute").fill("60");
  await page.getByRole("button", { name: "Save", exact: false }).first().click();
  await expect(page.locator(".toast").first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Most requests a minute")).toHaveValue("60");
  await expectSound(page);

  await page.goto("/admin/webhooks");
  await page.getByRole("button", { name: "New webhook" }).click();
  const dialog = page.getByRole("dialog", { name: "New webhook" });
  await dialog.getByLabel("Name").fill("Quiz");
  await dialog.getByLabel("Address to send to").fill("https://quiz.example/hooks");
  await dialog.getByLabel("An account is disabled").check();
  await dialog.getByRole("button", { name: "Make webhook" }).click();
  await expect(page.locator("[data-secret-value]")).toContainText("whsec_");
  await page.getByRole("button", { name: "I have copied it" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Quiz" })).toBeVisible();
  await expectSound(page);

  await page.goto("/admin/api#session");
  const session = page.locator("#session");
  await session.getByRole("button", { name: "Try it as yourself" }).click();
  await expect(session.locator("[data-try-answer]")).toContainText('"authenticated": true');
  await expectSound(page);
});
