import { defineConfig } from "@playwright/test";
import { BASE_URL } from "./lib/settings.js";

export default defineConfig({
  testDir: "./tests",
  globalSetup: "./global-setup.js", // wakes the API and signs in once per role
  outputDir: "./test-results",

  // A live system: one test at a time, and a failure is never tried again
  workers: 1,
  fullyParallel: false,
  retries: 0,

  timeout: 90_000,
  expect: { timeout: 20_000 }, // the free API is slow at times
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"], ["html", { open: "never" }]],

  use: {
    baseURL: BASE_URL,
    browserName: "chromium",
    channel: "chromium", // the full browser even when hidden, so Playwright's second download is not needed
    screenshot: "only-on-failure",
    // A trace stores every request with its login token, so it stays off. Only public.spec.js, which never signs in, turns it on.
    trace: "off",
  },

  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    // Only the login and dashboard tests, which carry the @phone tag
    { name: "phone", grep: /@phone/, use: { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  ],
});
