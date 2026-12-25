import { defineConfig, devices } from "@playwright/test";

const port = 8801;
export const baseURL = `http://localhost:${port}`;

/** Real browser against the whole app on in-process Postgres (local/server.ts). */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "line",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "node scripts/local.mjs",
    env: { PORT: String(port), SECOND_OWNER: "1" },
    url: `${baseURL}/api/health`,
    reuseExistingServer: !process.env.CI,
  },
});
