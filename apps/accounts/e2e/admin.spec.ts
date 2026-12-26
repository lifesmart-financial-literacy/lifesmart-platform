import { expect, test } from "@playwright/test";
import { RECORDS, STAFF } from "./pages";
import { ALWAYS_OWNER_EMAILS } from "../../../packages/permissions/src/index";
import { baseURL } from "../playwright.config";
import { expectSound, freshEmail, mailTo, PASSWORD, signIn, signUp } from "./helpers";

/** One for each screen size, so that together they stay under the limit on changes a minute. */
const owner = () =>
  test.info().project.name === "phone" ? "owner2@staff.example" : "owner@staff.example";

for (const scheme of ["light", "dark"] as const) {
  for (const half of [0, 1]) {
    test(`staff pages are accessible and fit the screen in ${scheme}, part ${half + 1}`, async ({
      page,
    }) => {
      test.slow();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await signIn(page, owner());
      for (const path of STAFF.filter((_, i) => i % 2 === half)) {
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
  await signIn(page, owner());
  for (const [list, name] of RECORDS) {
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

test("the current page shows in the menu, and the current tab in the tabs", async ({
  page,
  isMobile,
}) => {
  await signIn(page, owner());
  if (!isMobile) {
    await page.goto("/admin/system");
    const rail = page.locator("#rail");
    await expect(rail.getByRole("link", { name: "System" })).toBeInViewport({ ratio: 1 });
    await expect(rail.getByRole("link", { name: "Sign out" })).toBeInViewport({ ratio: 1 });
  }
  await page.goto("/admin/orgs");
  await page.getByRole("link", { name: "Oakfield Academy" }).first().click();
  await page.locator(".tabs").getByRole("link", { name: "Notes" }).click();
  await expect(page).toHaveURL(/tab=notes/);
  await expect(page.locator('.tabs [aria-current="page"]')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("a job title can be saved without choosing a type", async ({ page, browser }) => {
  const theirs = await browser.newContext();
  const email = await signUp(await theirs.newPage());
  await theirs.close();
  await signIn(page, owner());
  await page.goto(`/admin/users?q=${encodeURIComponent(email)}`);
  await page.locator('main a[href^="/admin/users/"]').first().click();
  const form = page.locator('form[data-action$="/staff"]');
  await expect(form.getByLabel("Type")).toHaveValue("");
  await form.getByLabel("Job title").fill("Trustee");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Details saved.")).toBeVisible();
  await page.reload();
  await expect(form.getByLabel("Job title")).toHaveValue("Trustee");
  await expect(form.getByLabel("Type")).toHaveValue("");
});

test("take a copy of someone's data, then delete them", async ({ page, browser }) => {
  const theirs = await browser.newContext();
  const email = await signUp(await theirs.newPage());
  await theirs.close();
  await signIn(page, owner());
  await page.goto(`/admin/users?q=${encodeURIComponent(email)}`);
  await page.locator('main a[href^="/admin/users/"]').first().click();
  const pick = async (name: string) => {
    await page.locator("summary[aria-label^='Actions for']").click();
    await page.getByRole("button", { name, exact: true }).click();
  };
  const file = page.waitForEvent("download");
  await pick("Download their data");
  expect((await file).suggestedFilename()).toBe("lifesmart-account.json");
  await pick("Disable account");
  await page.locator("#disable").getByRole("button", { name: "Disable account" }).click();
  await expect(page.getByText("Account disabled.")).toBeVisible();
  await pick("Delete for good");
  const box = page.locator("#erase");
  await expectSound(page);
  await box.getByLabel("Why, and who asked").fill("They emailed us today");
  await box.getByLabel("Type their email address").fill("someone@else.example");
  await box.getByRole("button", { name: "Delete for good" }).click();
  await expect(box.getByText("Type their email address exactly.")).toBeVisible();
  await box.getByLabel("Type their email address").fill(email);
  await box.getByRole("button", { name: "Delete for good" }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await page.goto(`/admin/users?q=${encodeURIComponent(email)}`);
  await expect(page.locator('main a[href^="/admin/users/"]')).toHaveCount(0);
});

test("invite someone, see them listed, then take it back", async ({ page }) => {
  const email = freshEmail("invitee");
  await signIn(page, owner());
  await page.goto("/admin/invites");
  const form = page.locator('form[data-action="/api/admin/invites"]');
  await form.getByLabel("Email").fill(email);
  // Nobody is recorded as an intern unless someone chooses it.
  await expect(form.getByLabel("Type")).toHaveValue("");
  await form.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("Invitation sent.")).toBeVisible();
  expect((await mailTo(page.request, email, /invited/i)).link).toContain("/invite");

  await page.goto(`/admin/invites?q=${encodeURIComponent(email)}`);
  await page
    .getByRole("button", { name: /Cancel/ })
    .first()
    .click();
  await page.locator("dialog[open]").getByRole("button", { name: "Cancel invitation" }).click();
  await expect(page.locator("table, .rows").getByText("Cancelled").first()).toBeVisible();
});

test("pick several people, disable them, then undo", async ({ page }) => {
  await signIn(page, owner());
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
  await signIn(page, owner());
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
  await signIn(page, owner());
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
  await signIn(page, owner());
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
  await signIn(page, owner());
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
  await signIn(page, owner());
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

test("staff stop a subscription renewing, then keep it", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "One server, and one subscription to stop.");
  await signIn(page, "owner@staff.example");
  await page.goto("/admin/billing");
  await page.getByRole("link", { name: "Oakfield Academy" }).click();
  await page.getByRole("button", { name: "Stop renewing" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Stop renewing" }).click();
  await expect(page.getByText("Ending", { exact: true })).toBeVisible();
  await expectSound(page);
  await page.getByRole("button", { name: "Keep it going" }).click();
  await expect(page.getByText("Ending", { exact: true })).toBeHidden();
});

test("a role is copied, searched and changed, and saving says who it affects", async ({ page }) => {
  await signIn(page, "owner@staff.example");
  const name = `Helpers ${Math.random().toString(36).slice(2, 8)}`;
  await page.goto("/admin/roles/intern");
  await expect(page.getByText("This level is built in")).toBeVisible();
  await page.getByRole("button", { name: "Duplicate" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create role" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

  const boxes = page.locator("input[name=permissions]:visible");
  await page.getByLabel("Find a permission").fill("api key");
  await expect(boxes).toHaveCount(1);
  await expect(page.getByText("Sensitive").and(page.locator(":visible"))).toHaveCount(1);
  await page.getByLabel("Find a permission").fill("zzz");
  await expect(page.getByText("No permission matches that.")).toBeVisible();
  await page.getByLabel("Find a permission").fill("api key");
  await page.getByRole("button", { name: /^Turn on all of/ }).click();
  await expect(boxes).toBeChecked();
  // Nobody has it yet, so there is nobody to warn about.
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByText("Role saved.")).toBeVisible();

  // Desktop and phone run at once, so each has a person of its own.
  const who = test.info().project.name === "phone" ? "sample6" : "sample7";
  const role = page.url().split("/").pop();
  const { users } = await (await page.request.get(`/api/admin/users?q=${who}@`)).json();
  const given = await page.request.post(`/api/admin/users/${users[0].id}/roles`, {
    data: { roleIds: [...users[0].roleIds, role] },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(given.ok(), await given.text()).toBe(true);
  await page.reload();
  await page.getByLabel("Find a permission").fill("api key");
  await boxes.uncheck();
  await page.getByRole("button", { name: "Save role" }).click();
  const ask = page.getByRole("dialog", { name: "Change what 1 person can do?" });
  await expect(ask).toContainText("They lose");
  await expectSound(page);
  await ask.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByText("Role saved.")).toBeVisible();
  await expect(boxes.first()).not.toBeChecked();
});

test("invite a list of people, with the problems shown first", async ({ page }) => {
  await signIn(page, owner());
  await page.goto("/admin/invites?tab=several");
  const good = [freshEmail("list-a"), freshEmail("list-b")];
  await page.locator("[data-list-file]").setInputFiles({
    name: "teachers.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`Name,Email\n"Reed, Sam",${good[0]}\n,${good[1]}\n,${good[1]}\n,oops\n`),
  });
  await expect(page.getByLabel("People", { exact: true })).toHaveValue(/Reed, Sam/);
  await page.getByLabel("Joining").selectOption({ label: "Oakfield Academy" });
  await expect(page.getByLabel("Role there")).toBeVisible();
  await expect(page.getByLabel("Access level")).toBeHidden();
  await page.getByLabel("Message", { exact: false }).fill("See you on Monday");
  await page.getByRole("button", { name: "Check the list" }).click();
  await expect(page.getByRole("heading", { name: "2 people ready, 2 left out" })).toBeVisible();
  await expect(page.getByText("Not an email address")).toBeVisible();
  await expect(page.getByText("On the list twice")).toBeVisible();
  await expectSound(page);
  // Changing the list takes the old answer away.
  await page.getByLabel("People", { exact: true }).press("End");
  await page.getByLabel("People", { exact: true }).pressSequentially(" ");
  await expect(page.getByRole("button", { name: /Send 2/ })).toBeHidden();
  await page.getByRole("button", { name: "Check the list" }).click();
  await page.getByRole("button", { name: "Send 2 invitations" }).click();
  await expect(page.getByText("2 sent, 2 left out.")).toBeVisible();
  await expect(page).toHaveURL(/status=pending/);
  await expect(page.getByText(good[0]!)).toBeVisible();
  await mailTo(page.request, good[1]!, /invited/i);
});

test("make a link for a room, and join through it", async ({ page, browser }) => {
  await signIn(page, owner());
  await page.goto("/admin/invites?tab=links");
  await page.getByLabel("What it is for").fill("Staff day");
  await page.getByLabel("Organisation").selectOption({ label: "Oakfield Academy" });
  await page.getByRole("button", { name: "Make link" }).click();
  const box = page.locator("dialog[open]");
  await expect(box.getByRole("img", { name: /QR code/ })).toBeVisible();
  const url = await box.locator("code").innerText();
  await expectSound(page);
  await box.getByRole("button", { name: "Done" }).click();

  const visitor = await browser.newContext();
  const guest = await visitor.newPage();
  const email = freshEmail("guest");
  await guest.goto(url);
  await expect(guest.getByRole("heading", { name: "Join Oakfield Academy" })).toBeVisible();
  await expectSound(guest);
  await guest.getByLabel("Email").fill(email);
  await guest.getByRole("button", { name: "Send my invitation" }).click();
  await expect(guest.getByText("Check your email")).toBeVisible();
  expect((await mailTo(guest.request, email, /invited/i)).link).toContain("/invite");
  await visitor.close();

  await page.reload();
  await expect(page.getByText("1 of 30").first()).toBeVisible();
  await page.getByRole("button", { name: "Turn off the link Staff day" }).first().click();
  await page.locator("dialog[open]").getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByText("Link turned off.")).toBeVisible();
});

test("the developer makes a token, finds an endpoint and revokes the token", async ({ page }) => {
  // Both projects share one server, so only the first to get here makes the account.
  const email = ALWAYS_OWNER_EMAILS[0];
  const data = { email, name: "Dev Person", password: PASSWORD };
  const headers = { origin: baseURL, "x-lifesmart-agreed": "1" };
  await page.request.post("/api/auth/sign-up/email", { data, headers });
  const { link } = await mailTo(page.request, email, /./);
  await page.goto(link);
  await signIn(page, email);

  await page.goto("/admin/mcp");
  await page.getByRole("searchbox", { name: "Search", exact: true }).fill("sign-up domain");
  await expect(page.getByRole("link", { name: /domain/i }).first()).toBeVisible();
  await expect(page).toHaveURL(/q=sign-up/);
  await expectSound(page);
  await page.goto("/admin/mcp/admin_users_list");
  await expect(page.getByRole("button", { name: "Copy curl command" })).toBeVisible();
  await expectSound(page);
  await page.goto("/admin/mcp?tab=connect");
  await expectSound(page);

  const name = `Laptop ${Math.random().toString(36).slice(2, 8)}`;
  await page.goto("/admin/mcp?tab=tokens");
  await page.getByRole("button", { name: "New token" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New token" });
  await dialog.getByLabel("Which program is it for?").fill(name);
  await expectSound(page);
  await dialog.getByRole("button", { name: "Make token" }).click();
  await expect(page.locator("[data-secret-value]")).toContainText("lsmcp_");
  const secret = await page.locator("[data-secret-value]").innerText();
  const whoami = () =>
    page.request.get("/api/mcp/v1/whoami", { headers: { authorization: `Bearer ${secret}` } });
  expect((await whoami()).status()).toBe(200);
  await page.getByRole("button", { name: "I have copied it" }).click();
  await page.getByRole("button", { name: `Revoke ${name}` }).click();
  await expect(page.getByText("Token revoked.")).toBeVisible();
  expect((await whoami()).status()).toBe(401);
  await expectSound(page);
});
