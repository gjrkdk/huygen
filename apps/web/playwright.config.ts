import { defineConfig, devices } from "@playwright/test";
import { fakeEmailOutbox } from "./e2e/fake-email-outbox";

const port = Number(process.env.E2E_PORT ?? 3197);
const fakeServicesPort = port + 1;
const firstAccountPort = port + 2;
const signUpLimitPort = port + 3;
const calendarPort = port + 4;
const freePlanPort = port + 5;
const noBillingPort = port + 6;
const firstAccountOnly = /\.first\.spec\.ts$/;
const signUpLimitOnly = /\.limit\.spec\.ts$/;
const calendarOnly = /\.calendar\.spec\.ts$/;
const freePlanOnly = /\.free-plan\.spec\.ts$/;
const noBillingOnly = /\.no-billing\.spec\.ts$/;

const signUpLeftOut = {};

const fakeEmail = {
  EMAIL_TRANSPORT: "fake",
  EMAIL_FROM: "invoices@huygen.example",
  EMAIL_FAKE_REFUSED_RECIPIENTS: "refused@example.com",
  EMAIL_FAKE_OUTBOX: fakeEmailOutbox,
};

const emailLeftOut = {};

const hostedWithoutBilling = { HOSTED: "true" };

const hosted = {
  ...hostedWithoutBilling,
  STRIPE_SECRET_KEY: "sk_test_end_to_end",
  STRIPE_WEBHOOK_SECRET: "whsec_end_to_end",
  STRIPE_PRICE_MONTHLY: "price_monthly",
  STRIPE_PRICE_YEARLY: "price_yearly",
};

const hostedOnTheFreePlan = { ...hosted, FREE_ACCESS_DAYS: "0" };

const hostedLeftOut = {};

const fakeProviderKeys = {
  GOOGLE_CLIENT_ID: "end-to-end.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "end-to-end-google-secret",
  MICROSOFT_CLIENT_ID: "00000000-0000-4000-8000-0000000e2e00",
  MICROSOFT_CLIENT_SECRET: "end-to-end-microsoft-secret",
  GITHUB_CLIENT_ID: "Iv23liEndToEnd00000",
  GITHUB_CLIENT_SECRET: "end-to-end-github-secret",
  GITHUB_APP_SLUG: "huygen-end-to-end",
  LINEAR_CLIENT_ID: "end-to-end-linear-client",
  LINEAR_CLIENT_SECRET: "end-to-end-linear-secret",
};

const providersLeftOut = {};

const fakeSuggestions = { GOOGLE_CALENDAR: "fake", ACTIVITY_SOURCE: "fake" };

const suggestionsLeftOut = {};

function appServer(
  appPort: number,
  signUp: { SIGN_UP: "first" | "open" } | typeof signUpLeftOut,
  email: typeof fakeEmail | typeof emailLeftOut,
  hosting: typeof hosted | typeof hostedOnTheFreePlan | typeof hostedWithoutBilling | typeof hostedLeftOut,
  attemptsPerHour = "100000",
  providers: typeof fakeProviderKeys | typeof providersLeftOut = providersLeftOut,
  suggestions: typeof fakeSuggestions | typeof suggestionsLeftOut = suggestionsLeftOut,
) {
  return {
    command: `pnpm --filter @huygen/db with-database --temporary -- pnpm --filter @huygen/web start --port ${appPort}`,
    url: `http://localhost:${appPort}/sign-in`,
    env: {
      BETTER_AUTH_SECRET: "an-end-to-end-test-secret-that-is-long-enough",
      BETTER_AUTH_URL: `http://localhost:${appPort}`,
      VIES_URL: `http://localhost:${fakeServicesPort}/check-vat-number`,
      ECB_URL: `http://localhost:${fakeServicesPort}/ecb/eurofxref-hist-90d.xml`,
      STRIPE_URL: `http://localhost:${fakeServicesPort}/stripe`,
      HARVEST_URL: `http://localhost:${fakeServicesPort}/harvest/v2`,
      PEPPOL_TRANSPORT: "fake",
      CALENDAR_LINKS: "fake",
      PEPPOL_FAKE_PARTICIPANTS: "0208:0987654394",
      PEPPOL_FAKE_VERIFIED_AFTER_READS: "2",
      PEPPOL_FAKE_DELIVERED_AFTER_READS: "2",
      SIGN_UP_ATTEMPTS_PER_HOUR: attemptsPerHour,
      ...email,
      ...signUp,
      ...hosting,
      ...providers,
      ...suggestions,
    },
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM" as const, timeout: 10_000 },
  };
}

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", testIgnore: [firstAccountOnly, signUpLimitOnly, calendarOnly, freePlanOnly, noBillingOnly], use: { ...devices["Desktop Chrome"] } },
    {
      name: "first account",
      testMatch: firstAccountOnly,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${firstAccountPort}` },
    },
    {
      name: "sign up limit",
      testMatch: signUpLimitOnly,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${signUpLimitPort}` },
    },
    {
      name: "calendar",
      testMatch: calendarOnly,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${calendarPort}`, timezoneId: "Europe/Amsterdam" },
    },
    {
      name: "free plan",
      testMatch: freePlanOnly,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${freePlanPort}` },
    },
    {
      name: "hosted without billing",
      testMatch: noBillingOnly,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${noBillingPort}` },
    },
  ],
  webServer: [
    {
      command: `node e2e/fake-services.ts ${fakeServicesPort}`,
      url: `http://localhost:${fakeServicesPort}`,
      reuseExistingServer: false,
    },
    appServer(port, { SIGN_UP: "open" }, fakeEmail, hosted),
    appServer(firstAccountPort, signUpLeftOut, emailLeftOut, hostedLeftOut, undefined, fakeProviderKeys),
    appServer(signUpLimitPort, { SIGN_UP: "open" }, fakeEmail, hostedLeftOut, "5"),
    appServer(calendarPort, { SIGN_UP: "open" }, fakeEmail, hosted, undefined, providersLeftOut, fakeSuggestions),
    appServer(freePlanPort, { SIGN_UP: "open" }, fakeEmail, hostedOnTheFreePlan),
    appServer(noBillingPort, { SIGN_UP: "open" }, fakeEmail, hostedWithoutBilling),
  ],
});
