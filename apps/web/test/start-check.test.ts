import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const startCheck = fileURLToPath(new URL("../lib/start-check.ts", import.meta.url));
const tsx = createRequire(import.meta.resolve("@huygen/api")).resolve("tsx/cli");

const email = { EMAIL_TRANSPORT: "smtp", SMTP_HOST: "smtp.example", EMAIL_FROM: "huygen@example.com", BETTER_AUTH_URL: "https://huygen.example" };

const withoutStripe = { STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "", STRIPE_PRICE_MONTHLY: "", STRIPE_PRICE_YEARLY: "" };

const withoutProviders = {
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  MICROSOFT_CLIENT_ID: "",
  MICROSOFT_CLIENT_SECRET: "",
  GITHUB_CLIENT_ID: "",
  GITHUB_CLIENT_SECRET: "",
  LINEAR_CLIENT_ID: "",
  LINEAR_CLIENT_SECRET: "",
};

const noEmail = { EMAIL_TRANSPORT: "", BETTER_AUTH_URL: "" };

function start(signUp: string, environment: Record<string, string> = noEmail) {
  return spawnSync(process.execPath, [tsx, startCheck], {
    env: { ...process.env, HOSTED: "", ...withoutStripe, ...withoutProviders, ...environment, SIGN_UP: signUp },
    encoding: "utf8",
    timeout: 60_000,
  });
}

describe("the start check", { timeout: 120_000 }, () => {
  it("stops the app on an unknown SIGN_UP, naming first and open", () => {
    const started = start("closed");

    expect(started.status).toBe(1);
    expect(started.stderr).toContain('SIGN_UP is "closed"');
    expect(started.stderr).toContain('"first"');
    expect(started.stderr).toContain('"open"');
  });

  it("stops the app under open without an email transport, saying open sign up needs email and how to set it", () => {
    const started = start("open");

    expect(started.status).toBe(1);
    expect(started.stderr).toContain('SIGN_UP is "open", which needs email');
    expect(started.stderr).toContain('Set EMAIL_TRANSPORT to "smtp" with SMTP_HOST and EMAIL_FROM');
  });

  it("stops the app on a HOSTED that is not true or false", () => {
    const started = start("first", { ...noEmail, HOSTED: "yes" });

    expect(started.status).toBe(1);
    expect(started.stderr).toContain('HOSTED is "yes"; leave it out, or set it to "true" or "false".');
  });

  it("stops the app on a partial Stripe configuration, naming the variables that are missing", () => {
    const started = start("first", { ...noEmail, STRIPE_SECRET_KEY: "sk_test_123", STRIPE_WEBHOOK_SECRET: "", STRIPE_PRICE_MONTHLY: "", STRIPE_PRICE_YEARLY: "" });

    expect(started.status).toBe(1);
    expect(started.stderr).toContain("set STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_MONTHLY and STRIPE_PRICE_YEARLY");
  });

  it("lets the app start with all four Stripe variables", () => {
    const stripe = { STRIPE_SECRET_KEY: "sk_test_123", STRIPE_WEBHOOK_SECRET: "whsec_123", STRIPE_PRICE_MONTHLY: "price_monthly", STRIPE_PRICE_YEARLY: "price_yearly" };

    expect(start("first", { ...noEmail, ...stripe }).status).toBe(0);
  });

  it("stops the app with only one of the two Google keys, naming the one that is missing", () => {
    const started = start("first", { ...noEmail, BETTER_AUTH_URL: "https://huygen.example", GOOGLE_CLIENT_ID: "client" });

    expect(started.status).toBe(1);
    expect(started.stderr).toContain("set GOOGLE_CLIENT_SECRET, or leave out GOOGLE_CLIENT_ID to run without Google.");
  });

  it("stops the app with only one of the two Microsoft keys, and starts it with both", () => {
    const address = { ...noEmail, BETTER_AUTH_URL: "https://huygen.example" };
    const started = start("first", { ...address, MICROSOFT_CLIENT_SECRET: "secret" });

    expect(started.status).toBe(1);
    expect(started.stderr).toContain("set MICROSOFT_CLIENT_ID, or leave out MICROSOFT_CLIENT_SECRET to run without Microsoft.");
    expect(start("first", { ...address, MICROSOFT_CLIENT_ID: "client", MICROSOFT_CLIENT_SECRET: "secret" }).status).toBe(0);
  });

  it("stops the app with only one of the two GitHub keys, and starts it with both", () => {
    const address = { ...noEmail, BETTER_AUTH_URL: "https://huygen.example" };
    const started = start("first", { ...address, GITHUB_CLIENT_ID: "Iv23liExample" });

    expect(started.status).toBe(1);
    expect(started.stderr).toContain("set GITHUB_CLIENT_SECRET, or leave out GITHUB_CLIENT_ID to run without GitHub.");
    expect(start("first", { ...address, GITHUB_CLIENT_ID: "Iv23liExample", GITHUB_CLIENT_SECRET: "secret" }).status).toBe(0);
  });

  it("stops the app with GITHUB_APP_SLUG and no GitHub keys", () => {
    const started = start("first", { ...noEmail, BETTER_AUTH_URL: "https://huygen.example", GITHUB_APP_SLUG: "huygen-example" });

    expect(started.status).toBe(1);
    expect(started.stderr).toContain("leave out GITHUB_APP_SLUG to run without the connection.");
  });

  it("stops the app with only one of the two Linear keys, and starts it with both", () => {
    const address = { ...noEmail, BETTER_AUTH_URL: "https://huygen.example" };
    const started = start("first", { ...address, LINEAR_CLIENT_ID: "client" });

    expect(started.status).toBe(1);
    expect(started.stderr).toContain("set LINEAR_CLIENT_SECRET, or leave out LINEAR_CLIENT_ID to run without Linear.");
    expect(start("first", { ...address, LINEAR_CLIENT_ID: "client", LINEAR_CLIENT_SECRET: "secret" }).status).toBe(0);
  });

  it("lets the app start with both Google keys", () => {
    const google = { BETTER_AUTH_URL: "https://huygen.example", GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" };

    expect(start("first", { ...noEmail, ...google }).status).toBe(0);
  });

  it("lets the app start under first, and under open with email", () => {
    expect(start("first").status).toBe(0);
    expect(start("open", email).status).toBe(0);
    expect(start("open", { ...email, HOSTED: "true" }).status).toBe(0);
  });
});
