import { defineConfig, devices } from "@playwright/test";
import { BASE_URL } from "./e2e/settings.mjs";

export default defineConfig({
  testDir: "./e2e/tests",
  outputDir: "./e2e/.output/results",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 1, // one test at a time keeps a developer PC usable
  reporter: [["list"], ["html", { outputFolder: "./e2e/.output/report", open: "never" }]],
  use: {
    baseURL: BASE_URL,
    timezoneId: "Asia/Manila", // the gym's time zone
    serviceWorkers: "block", // cached answers would hide what the server says
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: "auth.setup.mjs" },
    {
      name: "desktop",
      testIgnore: ["mobile.spec.mjs", "backup.spec.mjs", "auth.setup.mjs"],
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },
    {
      name: "mobile",
      testMatch: "mobile.spec.mjs",
      use: { ...devices["Pixel 7"] },
      dependencies: ["setup"],
    },
    {
      // Last and alone: it replaces all data and signs everyone out.
      name: "backup",
      testMatch: "backup.spec.mjs",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["desktop", "mobile"],
    },
  ],
  webServer: {
    command: "node e2e/start-server.mjs",
    url: `${BASE_URL}/api/health`,
    timeout: 120_000,
    // Never test against a server that happens to be running: it could be
    // connected to a real database.
    reuseExistingServer: false,
  },
});
