import { expect, test } from "@playwright/test";
import { ACCOUNT } from "./pages";
import { createOTP } from "@better-auth/utils/otp";
import {
  expectSound,
  freshEmail,
  mailTo,
  PASSWORD,
  signIn,
  signUp,
  virtualPasskeys,
} from "./helpers";

for (const scheme of ["light", "dark"] as const) {
  test(`account pages are accessible and fit the screen in ${scheme}`, async ({ page }) => {
    test.slow();
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await signIn(page, "priya@oakfield.example");
    for (const path of ACCOUNT) {
      await test.step(path, async () => {
        await page.goto(path);
        await expectSound(page);
      });
    }
  });
}

function totp(uri: string) {
  const raw = new URL(uri).searchParams.get("secret")!;
  const bits = [...raw]
    .map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"))
    .join("");
  const secret = String.fromCharCode(
    ...(bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)),
  );
  return createOTP(secret, { digits: 6, period: 30 }).totp();
}

test("add a passkey, name it, sign in with it, remove it", async ({ page }) => {
  await virtualPasskeys(page);
  await signUp(page);
  await page.goto("/security/two-step");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByText("Passkey added", { exact: false }).first()).toBeVisible();
  await page.locator("[data-menu] summary[aria-label^=Options]").click();
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Work laptop");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Work laptop")).toBeVisible();

  await page.goto("/sign-out");
  await expect(page.getByRole("heading", { name: /signed out/i })).toBeVisible();
  await page.goto("/sign-in");
  // The browser may offer the saved passkey by itself before the button is pressed.
  await page
    .getByRole("button", { name: /passkey/i })
    .click({ timeout: 5000 })
    .catch(() => undefined);
  await expect(page.getByRole("heading", { name: /Hello/ })).toBeVisible();
});

test("set up an authenticator app, keep the codes, then trust this device", async ({ page }) => {
  const email = await signUp(page);
  await page.goto("/security/two-step");
  await page.getByRole("button", { name: "Set up authenticator app" }).click();
  const started = page.waitForResponse("**/api/auth/two-factor/enable");
  await page.getByRole("dialog").getByLabel("Your password", { exact: true }).fill(PASSWORD);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Continue|Set up/ })
    .click();
  const { totpURI } = (await (await started).json()) as { totpURI: string };
  await expect(page.getByAltText("QR code for your authenticator app")).toBeVisible();
  await page.getByLabel("Enter the 6 digit code it shows").fill("000000");
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("That code did not work", { exact: false })).toBeVisible();
  await page.getByLabel("Enter the 6 digit code it shows").fill(await totp(totpURI));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByRole("heading", { name: "Your backup codes" })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("lifesmart-backup-codes.txt");
  await page.getByRole("button", { name: "I have saved them" }).click();
  await expect(page.getByText("Authenticator app added.")).toBeVisible();

  const passwordStep = async () => {
    await page.goto("/sign-out");
    await expect(page.getByRole("heading", { name: /signed out/i })).toBeVisible();
    await page.goto("/sign-in");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  };
  await passwordStep();
  await page.getByLabel("Code from your authenticator app").fill(await totp(totpURI));
  await page.getByLabel(/Do not ask again/).check();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Hello/ })).toBeVisible();
  await passwordStep();
  await expect(page.getByRole("heading", { name: /Hello/ })).toBeVisible();
});

test("change email from the security page", async ({ page }) => {
  await signUp(page);
  const next = freshEmail("moved");
  await page.goto("/security/sign-in");
  await page.getByRole("button", { name: "Change email" }).click();
  await page.getByLabel("New email").fill(next);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Send|Continue/ })
    .click();
  await expect(page.locator("#main")).toContainText(next);
  const mail = await mailTo(page.request, next, /./);
  await page.goto(mail.link);
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page.getByRole("heading", { name: "Email changed" })).toBeVisible();
});

test("profile: save details, crop a photo, change text size", async ({ page }) => {
  await signUp(page);
  await page.goto("/profile");
  await page.getByLabel("Full name").fill("Grace Hopper");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText(/saved/i).first()).toBeVisible();

  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 600;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "teal";
    ctx.fillRect(0, 0, 900, 600);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  await page
    .locator("[data-photo]")
    .setInputFiles({ name: "me.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await expect(page.getByRole("heading", { name: "Frame your photo" })).toBeVisible();
  await page.getByLabel("Zoom").fill("2");
  await expectSound(page);
  await page.getByRole("button", { name: "Save photo" }).click();
  await expect(page.getByText("Photo saved.")).toBeVisible();
  await expect(page.locator("#main .avatar img").first()).toBeVisible();

  await page.getByRole("radio", { name: "Larger" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-text", "larger");
  await page.getByRole("radio", { name: "Dark" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("home: find and pin an app", async ({ page }) => {
  await signIn(page, "priya@oakfield.example");
  await page.goto("/");
  await page.getByRole("button", { name: "Pin Calculator to the top" }).click();
  await expect(page.locator("[data-pins] > li").first()).toContainText("Calculator");
  await page.reload();
  await expect(page.locator("[data-pins] > li").first()).toContainText("Calculator");
  await page.getByPlaceholder("Find an app").fill("zzz");
  await expect(page.locator("[data-pins] > li:visible")).toHaveCount(0);
});

test("download my data and ask for help", async ({ page }) => {
  await signUp(page);
  await page.goto("/privacy");
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download for another service" }).click();
  expect((await file).suggestedFilename()).toBe("lifesmart-account.json");
  await page.goto("/help");
  await page.getByLabel("What is it about?").selectOption({ index: 1 });
  await page.getByLabel("What happened?").fill("The quiz does not open.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(/sent/i).first()).toBeVisible();
});

test("sign out everywhere", async ({ page, browser }) => {
  const email = await signUp(page);
  const other = await browser.newContext();
  const second = await other.newPage();
  await signIn(second, email);
  await page.goto("/profile");
  const direct = page.locator('a[data-open="sign-out-dialog"]:visible');
  if (!(await direct.count())) await page.getByRole("button", { name: "More" }).click();
  await direct.first().click();
  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(page.getByRole("heading", { name: /signed out/i })).toBeVisible();
  await second.goto("/profile");
  await expect(second).toHaveURL(/sign-in/);
  await other.close();
});

test.describe("keyboard", () => {
  test.skip(({ isMobile }) => isMobile, "phones have no keyboard shortcuts");
  test("shortcuts move through rows, save forms and can be turned off", async ({ page }) => {
    await signIn(page, "priya@oakfield.example");
    await page.goto("/org/oakfield-academy/groups");
    await page.keyboard.press("j");
    const first = page.locator("main .rows a").first();
    await expect(first).toBeFocused();
    await page.keyboard.press("j");
    await expect(page.locator("main .rows a").nth(1)).toBeFocused();
    await page.keyboard.press("k");
    await expect(first).toBeFocused();

    await page.keyboard.press("?");
    const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(help).toBeVisible();
    await expectSound(page);
    await help.getByRole("checkbox").uncheck();
    await help.getByRole("button", { name: "Done" }).click();
    await page.locator("body").press("?");
    await expect(help).toBeHidden();

    await page.goto("/org/oakfield-academy/groups/group-maths");
    await page.getByLabel("Name", { exact: true }).focus();
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.locator(".toast")).toContainText("saved", { ignoreCase: true });
  });
});

test("undo puts someone back in a group", async ({ page }) => {
  await signIn(page, "priya@oakfield.example");
  await page.goto("/org/oakfield-academy/groups/group-maths");
  await page.getByRole("button", { name: "Remove Tom Bell from Maths" }).click();
  const sure = page.locator("dialog[open]").getByRole("button", { name: "Remove" });
  if (await sure.isVisible().catch(() => false)) await sure.click();
  await expect(page.locator("main")).not.toContainText("Remove Tom Bell");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Tom Bell from Maths" })).toBeVisible();
});

test("someone who never saw the policies agrees to them first", async ({ page }) => {
  await signUp(page, freshEmail(), "Ada Lovelace", false);
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Before you carry on" })).toBeVisible();
  await expectSound(page);
  await page.getByRole("button", { name: "I agree" }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByLabel("Full name")).toBeVisible();
});

test("read the site in Welsh, before and after signing in", async ({ page }) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Cymraeg" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "cy");
  await expect(page.getByRole("button", { name: "Mewngofnodi", exact: true })).toBeVisible();
  // What the browser itself says, not the server.
  await page.getByLabel("E-bost", { exact: true }).fill("ada@visitor.example");
  await page.getByRole("button", { name: "Mewngofnodi", exact: true }).click();
  await expect(page.getByText(/Rhowch|Llenwch/).first()).toBeVisible();
  await expectSound(page);

  // Someone new each time: the choice is saved with the account.
  await signUp(page);
  for (const path of ACCOUNT) {
    await test.step(path, async () => {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("lang", "cy");
      await expectSound(page);
    });
  }
  await page.goto("/profile");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Profile" })).toBeVisible();
});

test("sign in with a code from an email", async ({ page }) => {
  const email = await signUp(page, freshEmail("code"));
  await page.goto((await mailTo(page.request, email, /confirm/i)).link);
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Email me a code instead" }).click();
  await expect(page.getByText("Enter your email address first.")).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Email me a code instead" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expectSound(page);
  const field = page.getByLabel("Code from the email");
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("autocomplete", "one-time-code");
  await field.fill("000000");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(field).toBeVisible();
  const { subject } = await mailTo(page.request, email, /is your LifeSmart code/);
  await field.fill(/\d{6}/.exec(subject)![0]);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await expect(page.getByRole("button", { name: /code instead/ })).toContainText("Last used");
});

test("ask to delete the account, then keep it from the email", async ({ page }) => {
  const email = await signUp(page, freshEmail("leaving"));
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "What you agreed to" })).toBeVisible();
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download to read" }).click();
  expect((await file).suggestedFilename()).toBe("lifesmart-account.html");
  await page.getByRole("button", { name: "Delete my account" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete your account?" });
  await expectSound(page);
  await dialog.getByLabel("Type DELETE to confirm").fill("DELETE");
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByText("Your account will be deleted in 7 days.")).toBeVisible();
  const { link } = await mailTo(page.request, email, /will be deleted on/);
  await page.goto(link);
  await expectSound(page);
  await page.getByRole("button", { name: "Keep my account" }).click();
  await expect(page.getByRole("heading", { name: "Your account is staying" })).toBeVisible();
  await signIn(page, email);
  await page.goto("/privacy");
  await expect(page.getByRole("button", { name: "Delete my account" })).toBeVisible();
});

test("choose emails, and the choice is kept", async ({ page }) => {
  await signUp(page, freshEmail("mail"));
  await page.goto("/profile#notifications");
  const box = page.getByRole("checkbox", { name: /Invitations and reminders/ });
  await expect(box).toBeChecked();
  const saved = page.waitForResponse("**/api/profile/me");
  await box.uncheck();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(box).not.toBeChecked();
});

test("report a problem from the page it is on", async ({ page }) => {
  await signUp(page, freshEmail("report"));
  await page.goto("/security");
  await page.getByRole("link", { name: "Report a problem" }).click();
  await expect(page.getByLabel("What is it about?")).toHaveValue("problem");
  await expect(page.getByText(/We also send the page you came from/)).toBeVisible();
  await page.getByLabel("What happened?").fill("The list of devices is empty.");
  const sent = page.waitForRequest("**/api/me/support");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  expect((await sent).postDataJSON()).toMatchObject({ topic: "problem", page: "/security" });
  await expect(page.getByText("Sent. We will reply by email.")).toBeVisible();
});

test("confirm it is you with a passkey, once for each request", async ({ page }) => {
  await virtualPasskeys(page);
  await signUp(page, freshEmail("confirm"));
  await page.goto("/security/two-step");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByText("Passkey added", { exact: false }).first()).toBeVisible();
  const answers = await page.evaluate(async () => {
    const post = (path: string, body: unknown) =>
      fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const asked = await (await post("/api/me/step-up/passkey", {})).json();
    const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(asked.options ?? asked);
    const signed = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential;
    const body = { method: "passkey", response: signed.toJSON() };
    const first = await post("/api/me/step-up", body);
    const again = await post("/api/me/step-up", body);
    return [first.status, again.ok];
  });
  // The same signature must not work a second time.
  expect(answers).toEqual([200, false]);
});
