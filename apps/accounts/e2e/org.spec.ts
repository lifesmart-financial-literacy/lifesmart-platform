import { expect, test } from "@playwright/test";
import { ORGANISATION } from "./pages";
import { expectSound, freshEmail, mailTo, signIn } from "./helpers";

const SCHOOL = "/org/oakfield-academy";

for (const scheme of ["light", "dark"] as const) {
  test(`every organisation page is sound in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await signIn(page, "priya@oakfield.example");
    for (const path of ORGANISATION) {
      await page.goto(path);
      await expectSound(page);
    }
  });
}

test("every page in the menu shows without scrolling on a laptop", async ({ page, isMobile }) => {
  test.skip(isMobile, "phones have the bar at the bottom instead");
  await signIn(page, "priya@oakfield.example");
  await page.goto(SCHOOL);
  const rail = page.locator("#rail");
  for (const name of ["Overview", "History", "Sign out"])
    await expect(rail.getByRole("link", { name })).toBeInViewport({ ratio: 1 });
});

test("an organisation's own sign-in page is sound", async ({ page }) => {
  await page.goto("/o/oakfield-academy");
  await expect(page.getByRole("heading", { name: "Sign in to Oakfield Academy" })).toBeVisible();
  await expectSound(page);
});

test("an owner invites someone and shares a tool with a new group", async ({ page }) => {
  await signIn(page, "priya@oakfield.example");
  await page.goto(`${SCHOOL}/people`);
  await page.getByRole("button", { name: "Invite people" }).click();
  const email = freshEmail("teacher");
  await page.getByLabel("Email addresses").fill(email);
  await page.getByRole("button", { name: "Send invitations" }).click();
  await expect(page.getByText("1 invitation sent.")).toBeVisible();
  await expect(page.locator("#invites")).toContainText(email);
  await mailTo(page.request, email, /invited/i);

  const name = `Year ${freshEmail("").slice(1, 6)}`;
  await page.goto(`${SCHOOL}/groups`);
  await page.getByRole("button", { name: "New group" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Add people" }).first().click();
  await page.getByRole("checkbox", { name: /Grace Okoro/ }).check();
  await page.getByRole("button", { name: "Add to group" }).click();
  await expect(page.locator("table")).toContainText("Grace Okoro");
});

test("an owner connects a directory, and sees its token once", async ({ page }, { project }) => {
  // Both sizes run at once on one server, and an organisation has one directory.
  const [who, where] =
    project.name === "phone"
      ? ["priya@oakfield.example", SCHOOL]
      : ["marcus@harbour.example", "/org/harbour-credit-union"];
  await signIn(page, who!);
  await page.goto(`${where}/directory`);
  await page.getByRole("button", { name: "Connect with SCIM" }).click();
  const box = page.getByRole("dialog", { name: "Copy your token now" });
  await expect(box.locator("code")).toHaveText(/^lsscim_/);
  const token = await box.locator("code").textContent();
  await box.getByRole("button", { name: "I have copied it" }).click();
  await expect(page.getByText("People on the list")).toBeVisible();
  expect(await page.content()).not.toContain(token);
  await expectSound(page);
  const mine = await page.request.get("/api/scim/v2/Users", {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(await mine.json()).toMatchObject({ totalResults: 0 });

  await page.getByRole("button", { name: "Disconnect" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("Where is your list?")).toBeVisible();
});

test("a logo is made smaller, then shown", async ({ page }) => {
  await signIn(page, "marcus@harbour.example");
  await page.goto("/org/harbour-credit-union/branding");
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 600;
    canvas.getContext("2d")!.fillRect(100, 100, 400, 300);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  await page.locator("#logo-file").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(page.getByText("Logo saved.")).toBeVisible();
  await expect(page.locator("#main .avatar img")).toHaveJSProperty("naturalWidth", 512);
});

test("an owner pays by card, and the tool is on when they come back", async ({ page }, info) => {
  // Both sizes share one server, and a plan can only be bought once.
  const [who, where, plan] =
    info.project.name === "phone"
      ? ["priya@oakfield.example", SCHOOL, "Financial Quiz"]
      : ["marcus@harbour.example", "/org/harbour-credit-union", "Net Worth Tool"];
  await signIn(page, who!);
  await page.goto(`${where}/billing`);
  const card = page.locator(".card", {
    has: page.getByRole("heading", { name: plan, exact: true }),
  });
  await card.getByLabel("Seats").fill("12");
  await card.getByRole("button", { name: "Pay by card" }).click();
  await expect(page.getByText("Thank you.")).toBeVisible();
  await page.goto(`${where}/tools`);
  await expect(page.getByText("of 12 seats").first()).toBeVisible();
  await expectSound(page);
});
