import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3197);
const viesPort = port + 1;

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `node e2e/fake-vies.ts ${viesPort}`,
      url: `http://localhost:${viesPort}`,
      reuseExistingServer: false,
    },
    {
      command: `pnpm --filter @huygen/db with-database --temporary -- pnpm --filter @huygen/web start --port ${port}`,
      url: `http://localhost:${port}/sign-in`,
      env: {
        BETTER_AUTH_SECRET: "an-end-to-end-test-secret-that-is-long-enough",
        BETTER_AUTH_URL: `http://localhost:${port}`,
        VIES_URL: `http://localhost:${viesPort}/check-vat-number`,
        ECB_URL: `http://localhost:${viesPort}/ecb/eurofxref-hist-90d.xml`,
        PEPPOL_TRANSPORT: "fake",
        PEPPOL_FAKE_PARTICIPANTS: "0208:0987654394",
        PEPPOL_FAKE_VERIFIED_AFTER_READS: "2",
        PEPPOL_FAKE_DELIVERED_AFTER_READS: "2",
      },
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    },
  ],
});
