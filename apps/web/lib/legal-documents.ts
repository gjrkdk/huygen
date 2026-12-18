import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { legalLanguages as languages, type LegalDocumentName, type LegalLanguage } from "./legal-links";

export const legalLanguages = Object.keys(languages) as LegalLanguage[];
export const legalDocuments = Object.keys(languages.en.titles) as LegalDocumentName[];

export interface Span {
  text: string;
  href?: string;
}

export type Block =
  | { kind: "title" | "heading" | "subheading" | "paragraph"; text: Span[] }
  | { kind: "list"; items: Span[][] };

const headingKinds = { "#": "title", "##": "heading", "###": "subheading" } as const;

const link = /\[([^\]]+)\]\(([^)\s]+)\)/g;

function spansOf(line: string): Span[] {
  const spans: Span[] = [];
  let rest = 0;
  for (const found of line.matchAll(link)) {
    if (found.index > rest) spans.push({ text: line.slice(rest, found.index) });
    spans.push({ text: found[1]!, href: found[2]! });
    rest = found.index + found[0].length;
  }
  if (rest < line.length) spans.push({ text: line.slice(rest) });
  return spans;
}

function blockOf(lines: string[]): Block {
  const heading = /^(#{1,3}) (.*)$/.exec(lines[0]!);
  if (heading) return { kind: headingKinds[heading[1] as keyof typeof headingKinds], text: spansOf(heading[2]!) };
  if (lines.every((line) => line.startsWith("- "))) return { kind: "list", items: lines.map((line) => spansOf(line.slice(2))) };
  return { kind: "paragraph", text: spansOf(lines.join(" ")) };
}

export function parseLegalText(text: string): Block[] {
  return text
    .split(/\n\s*\n/)
    .map((chunk) => chunk.split("\n").map((line) => line.trim()).filter((line) => line !== ""))
    .filter((lines) => lines.length > 0)
    .map(blockOf);
}

function isOneOf<Value extends string>(values: readonly Value[], value: string): value is Value {
  return (values as readonly string[]).includes(value);
}

export function isLegalLanguage(value: string): value is LegalLanguage {
  return isOneOf(legalLanguages, value);
}

export function isLegalDocument(value: string): value is LegalDocumentName {
  return isOneOf(legalDocuments, value);
}

export async function legalDocument(language: string, document: string) {
  if (!isLegalLanguage(language) || !isLegalDocument(document)) return null;
  return parseLegalText(await readFile(join(process.cwd(), "legal", language, `${document}.md`), "utf8"));
}
