import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3197);

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm --filter @huygen/db with-database --temporary -- pnpm --filter @huygen/web start --port ${port}`,
    url: `http://localhost:${port}/sign-in`,
    env: {
      BETTER_AUTH_SECRET: "an-end-to-end-test-secret-that-is-long-enough",
      BETTER_AUTH_URL: `http://localhost:${port}`,
    },
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
  },
});
