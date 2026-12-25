import { SIGNED_OUT } from "./pages";
import { expect, test } from "@playwright/test";
import { expectSound, freshEmail, mailTo, PASSWORD, signUp } from "./helpers";

test("sign-up checks each field, then asks to confirm the email", async ({ page }) => {
  const email = freshEmail();
  await page.goto("/sign-up");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Enter a full name.")).toBeVisible();
  await expect(page.getByText("Tick this to continue.")).toBeVisible();
  await expect(page.getByLabel("Full name")).toBeFocused();

  await page.getByLabel("Full name").fill("Ada Lovelace");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("short");
  await expect(page.getByText("7 more characters needed.")).toBeVisible();
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const { link } = await mailTo(page.request, email, /Confirm/);
  await page.goto(link);
  await expect(page).toHaveURL(/verified=1/);
});

test("a wrong password is explained and the right one signs in", async ({ page, context }) => {
  const email = await signUp(page);
  await context.clearCookies();
  await page.goto("/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("not the right one");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(/email and password do not match/);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("/");
});

test("a new confirmation link can be asked for from the error page", async ({ page, context }) => {
  const email = await signUp(page);
  await context.clearCookies();
  await page.goto("/error?error=email_not_verified");
  await page.getByRole("link", { name: "Check your email" }).click();
  await page.getByLabel("Email").fill(email);
  const sent = page.waitForResponse("**/api/auth/send-verification-email");
  await page.getByRole("button", { name: "Send the email again" }).click();
  expect((await sent).ok()).toBe(true);
  await expect(page.getByText(/a link is on its way/)).toBeVisible();
});

test("a forgotten password can be replaced from the email", async ({ page, context }) => {
  const email = await signUp(page);
  await context.clearCookies();
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const { link } = await mailTo(page.request, email, /Reset/);
  await page.goto(link);
  await page.getByLabel("New password", { exact: true }).fill("a completely new phrase");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByRole("status")).toHaveText(/password has been changed/);
});

test("signing out says so, and an app gets its visitor back", async ({ page }) => {
  await signUp(page);
  await page.goto("/sign-out");
  await expect(page.getByRole("heading", { name: "You are signed out" })).toBeVisible();
  expect((await (await page.request.get("/api/session")).json()).authenticated).toBe(false);
  await page.goto("/sign-out?redirect=/sign-up");
  await expect(page).toHaveURL("/sign-up");
});

test("a browser without passkeys is not offered one", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "PublicKeyCredential", { value: undefined });
  });
  await page.goto("/sign-in");
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toBeHidden();
});

test("an address with no organisation sign-in is told so beside the field", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Sign in with your organisation" }).click();
  await page.getByLabel("Work or school email").fill("someone@nowhere.example");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("We do not know an organisation sign-in")).toBeVisible();
});

for (const path of SIGNED_OUT) {
  test(`${path} is accessible in light and dark`, async ({ page }) => {
    await page.goto(path);
    await expectSound(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await expectSound(page);
  });
}

test("light and dark swap in one press, and stay for the next visit", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/sign-in");
  await expect(page.getByRole("button", { name: "Use light colours" })).toBeHidden();
  await page.getByRole("button", { name: "Use dark colours" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expectSound(page);
  await page.goto("/forgot-password");
  await page.getByRole("button", { name: "Use light colours" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("only shows what someone's organisation allows", async ({ page }) => {
  await page.route("**/api/sign-in/ways", (route) =>
    route.fulfill({
      json: { password: false, google: false, microsoft: true, code: true, organisation: null },
    }),
  );
  await page.goto("/sign-in");
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("ada@school.example");
  await page.getByLabel("Email", { exact: true }).press("Tab");
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeHidden();
  await expect(page.getByLabel("Password", { exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "Continue with Microsoft" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Email me a code instead" })).toBeVisible();
  await expect(page.getByText("does not use passwords")).toBeVisible();
  await expectSound(page);
});
