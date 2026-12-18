import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const startCheck = fileURLToPath(new URL("../lib/start-check.ts", import.meta.url));
const tsx = createRequire(import.meta.resolve("@huygen/api")).resolve("tsx/cli");

const email = { EMAIL_TRANSPORT: "smtp", SMTP_HOST: "smtp.example", EMAIL_FROM: "huygen@example.com", BETTER_AUTH_URL: "https://huygen.example" };

const noEmail = { EMAIL_TRANSPORT: "", BETTER_AUTH_URL: "" };

function start(signUp: string, environment: Record<string, string> = noEmail) {
  return spawnSync(process.execPath, [tsx, startCheck], {
    env: { ...process.env, HOSTED: "", ...environment, SIGN_UP: signUp },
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

  it("lets the app start under first, and under open with email", () => {
    expect(start("first").status).toBe(0);
    expect(start("open", email).status).toBe(0);
    expect(start("open", { ...email, HOSTED: "true" }).status).toBe(0);
  });
});
