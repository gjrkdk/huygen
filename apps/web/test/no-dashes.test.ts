import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const webRoot = join(import.meta.dirname, "..");
const ignored = new Set(["node_modules", ".next", ".next-typecheck", "test-results", "playwright-report"]);
const dashes = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (ignored.has(entry.name)) return [];
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(tsx?|css|mdx?)$/.test(entry.name) ? [path] : [];
  });
}

describe("web app copy", () => {
  it("contains no en dash or em dash", () => {
    const offenders = sourceFiles(webRoot).filter((file) => dashes.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});
