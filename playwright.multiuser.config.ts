import { defineConfig, devices } from "@playwright/test";

/**
 * Multi-user suite (U8): three accounts against the running Docker image, with
 * a Stalwart fixture standing in for the mail server. The legacy specs in
 * e2e/ (Supabase) have their own config and do not run here.
 *
 *   npx playwright test --config playwright.multiuser.config.ts
 *
 * Addresses come from E2E_BASE_URL (image, default http://127.0.0.1:3000) and
 * E2E_FIXTURE_URL (fixture control port, default http://127.0.0.1:8081).
 * No spec asserts a duration: waits are on state (expect, response), never on
 * the clock.
 */
export default defineConfig({
  testDir: "./e2e/multi-user",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/multi-user/global-setup.ts",
  // One database, one session per user: the specs run in order, one at a time.
  fullyParallel: false,
  workers: 1,
  // A retry would repeat logins and writes the image has already counted.
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000",
    locale: "en-US",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(process.env.CI && { channel: "chromium-headless-shell" }),
      },
    },
  ],
});
