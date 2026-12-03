import { defineConfig, devices } from "@playwright/test";

// Same specs on every engine. WebKit here is the Playwright WebKit build, not Safari itself.
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:47173" },
  webServer: {
    command: "node e2e/stub-server.mjs",
    // both stub origins must be up (the widget script and chest API come from the second one)
    url: "http://127.0.0.1:47174/widget/v1.js",
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
});
