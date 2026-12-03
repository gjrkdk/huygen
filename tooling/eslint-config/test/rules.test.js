import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";
import { huygen } from "../src/index.js";

const repositoryRoot = fileURLToPath(new URL("../../..", import.meta.url));
const eslint = new ESLint({ cwd: repositoryRoot, overrideConfigFile: true, overrideConfig: huygen });

async function ruleViolations(filePath, code) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.map((message) => message.ruleId);
}

describe("layering", () => {
  it.each([
    ["apps/web/app/page.tsx", 'import { createDatabase } from "@huygen/db";'],
    ["apps/web/app/page.tsx", 'import { getStatus } from "@huygen/domain";'],
    ["apps/web/lib/api.ts", 'import { startPostgres } from "@huygen/db/postgres";'],
    ["packages/api/src/index.ts", 'import { NextResponse } from "next/server";'],
    ["packages/api/src/index.ts", 'import next from "next";'],
    ["packages/api/src/index.ts", 'import { createDatabase } from "@huygen/db";'],
    ["packages/domain/src/index.ts", 'import { createApi } from "@huygen/api";'],
    ["packages/domain/src/index.ts", 'import page from "@huygen/web";'],
    ["packages/db/src/index.ts", 'import { getStatus } from "@huygen/domain";'],
  ])("%s may not run %s", async (filePath, code) => {
    expect(await ruleViolations(filePath, code)).toContain("no-restricted-imports");
  });

  it.each([
    ["apps/web/lib/api.ts", 'import { createApi } from "@huygen/api";'],
    ["packages/api/src/index.ts", 'import { getStatus } from "@huygen/domain";'],
    ["packages/domain/src/index.ts", 'import { createDatabase } from "@huygen/db";'],
  ])("%s may run %s", async (filePath, code) => {
    expect(await ruleViolations(filePath, code)).not.toContain("no-restricted-imports");
  });
});

describe("comments", () => {
  it.each([
    "// explains what the code does\nexport const a = 1;\n",
    "/* a block comment */\nexport const a = 1;\n",
    "/**\n * A doc comment\n */\nexport const a = 1;\n",
    "export const a = 1; // trailing remark\n",
    "// TODO later\nexport const a = 1;\n",
  ])("rejects %j", async (code) => {
    expect(await ruleViolations("packages/domain/src/example.ts", code)).toContain("huygen/no-comments");
  });

  it.each([
    "// @ts-expect-error the next line is wrong on purpose\nexport const a: number = '1';\n",
    "// @ts-ignore\nexport const a = 1;\n",
    "// @ts-nocheck\nexport const a = 1;\n",
    "/// <reference types=\"node\" />\nexport const a = 1;\n",
    "// eslint-disable-next-line no-console\nconsole.log(1);\n",
    "/* eslint-disable no-console */\nconsole.log(1);\n",
  ])("allows the directive %j", async (code) => {
    expect(await ruleViolations("packages/domain/src/example.ts", code)).not.toContain("huygen/no-comments");
  });

  it("applies to the web app as well", async () => {
    expect(await ruleViolations("apps/web/app/page.tsx", "// note\nexport const a = 1;\n")).toContain(
      "huygen/no-comments",
    );
  });
});
