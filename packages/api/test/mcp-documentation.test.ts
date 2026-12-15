import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { signUp } from "./api";
import { connect } from "./mcp-client";

const markdown = readFileSync(join(import.meta.dirname, "../../../docs/connect-an-agent.md"), "utf8");

const sections = {
  "Reading tools": "read",
  "Writing tools": "write",
  "Tools that ask for a confirmation": "confirm",
} as const;

function documentedTools() {
  return Object.entries(sections).flatMap(([heading, kind]) => {
    const title = `### ${heading}\n`;
    const start = markdown.indexOf(title);
    expect(start, `the section ${heading}`).toBeGreaterThanOrEqual(0);
    const rest = markdown.slice(start + title.length);
    const section = rest.slice(0, rest.search(/\n#{2,3} |$/));
    return [...section.matchAll(/^\| `([a-z_]+)` \|/gm)].map(([, name]) => ({ name: name!, kind }));
  });
}

describe("the page on connecting an agent", () => {
  it("lists every tool the server offers under reading, writing or asking for a confirmation, as the tool is marked", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const { tools } = await client.listTools();
    const served = tools.map(({ name, annotations }) => ({
      name,
      kind: annotations?.readOnlyHint ? "read" : annotations?.destructiveHint ? "confirm" : "write",
    }));

    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    expect(documentedTools().sort(byName)).toEqual(served.sort(byName));
    await client.close();
  });

  it("contains no en dash or em dash", () => {
    expect(markdown).not.toMatch(new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`));
  });
});
