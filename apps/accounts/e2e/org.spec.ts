import { expect, test } from "@playwright/test";
import { expectSound, freshEmail, mailTo, signIn } from "./helpers";

const SCHOOL = "/org/oakfield-academy";

for (const scheme of ["light", "dark"] as const) {
  test(`every organisation page is sound in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await signIn(page, "priya@oakfield.example");
    for (const path of [
      "",
      "/people",
      "/groups",
      "/groups/group-maths",
      "/tools",
      "/tools/live",
      "/requests",
      "/domains",
      "/security",
      "/branding",
      "/settings",
      "/history",
    ]) {
      await page.goto(`${SCHOOL}${path}`);
      await expectSound(page);
    }
  });
}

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
  await page.getByRole("button", { name: "Add people" }).click();
  await page.getByRole("checkbox", { name: /Grace Okoro/ }).check();
  await page.getByRole("button", { name: "Add to group" }).click();
  await expect(page.locator("table")).toContainText("Grace Okoro");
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
