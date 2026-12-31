import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

// Lets machines with their own Chromium skip the download.
const chromium = { launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined } };

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...chromium } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "phone", use: { ...devices["Pixel 7"], ...chromium } },
    { name: "phone-sideways", use: { ...devices["Pixel 7 landscape"], ...chromium } },
    { name: "tablet", use: { ...devices["Desktop Chrome"], ...chromium, viewport: { width: 820, height: 1180 }, hasTouch: true } },
  ],
  webServer: [
    { command: "node scripts/local-platform.mjs", port: 54321, reuseExistingServer: !process.env.CI },
    { command: `node --env-file=supabase/local.env node_modules/next/dist/bin/next start -p ${PORT}`, port: PORT, reuseExistingServer: !process.env.CI },
  ],
});
