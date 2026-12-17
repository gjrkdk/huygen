import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const startCheck = fileURLToPath(new URL("../lib/start-check.ts", import.meta.url));
const tsx = createRequire(import.meta.resolve("@huygen/api")).resolve("tsx/cli");

function start(signUp: string) {
  return spawnSync(process.execPath, [tsx, startCheck], { env: { ...process.env, SIGN_UP: signUp }, encoding: "utf8", timeout: 60_000 });
}

describe("the start check", { timeout: 120_000 }, () => {
  it("stops the app on an unknown SIGN_UP, naming first and open", () => {
    const started = start("closed");

    expect(started.status).toBe(1);
    expect(started.stderr).toContain('SIGN_UP is "closed"');
    expect(started.stderr).toContain('"first"');
    expect(started.stderr).toContain('"open"');
  });

  it("lets the app start under first and open", () => {
    expect(start("first").status).toBe(0);
    expect(start("open").status).toBe(0);
  });
});
