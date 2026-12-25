import { defineConfig, devices } from "@playwright/test";

const port = 8802;
export const baseURL = `http://localhost:${port}`;
/** The day every screenshot is taken on. */
export const TODAY = "2026-12-01T10:00:00Z";

/**
 * Pictures of every page, compared with the ones in e2e/screens. Its server is never changed by
 * the other tests and always thinks it is the same day. After an intended change to how a page
 * looks: `npm run test:visual -- --update-snapshots`, then look at the pictures that changed.
 * Another version of Chromium wraps lines differently, so use the one `npx playwright install`
 * fetches. If yours is somewhere else, give its path in VISUAL_BROWSER.
 */
export default defineConfig({
  testDir: "e2e",
  testMatch: "visual.ts",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never", outputFolder: "visual-report" }]]
    : "line",
  snapshotPathTemplate: "e2e/screens/{projectName}/{arg}{ext}",
  outputDir: "test-results/visual",
  globalSetup: "./e2e/visual-setup.ts",
  // A picture that differs will still differ the second time.
  retries: 0,
  use: {
    baseURL,
    timezoneId: "Europe/London",
    locale: "en-GB",
    // The error page shows this as its reference, which is otherwise random.
    extraHTTPHeaders: { "cf-ray": "0123456789abcdef" },
    contextOptions: { reducedMotion: "reduce" },
    // Draw letters the same way whatever the machine's own font settings are.
    launchOptions: {
      executablePath: process.env.VISUAL_BROWSER || undefined,
      args: ["--disable-lcd-text", "--font-render-hinting=none"],
    },
    // Only so that screens.css can be added.
    bypassCSP: true,
  },
  expect: {
    toHaveScreenshot: {
      maxDiffPixels: 60,
      animations: "disabled",
      scale: "css",
      stylePath: "e2e/screens.css",
    },
  },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: "node scripts/local.mjs",
    env: { PORT: String(port), LOCAL_NOW: TODAY },
    url: `${baseURL}/api/health`,
    // Always a fresh one, because what was done to an old one would show in the pictures.
    reuseExistingServer: false,
  },
});
