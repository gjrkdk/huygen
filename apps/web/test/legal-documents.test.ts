import { describe, expect, it } from "vitest";
import { legalDocument, legalDocuments, legalLanguages, parseLegalText } from "../lib/legal-documents";

describe("a legal text", () => {
  it("reads headings, paragraphs over several lines, lists and links", () => {
    const text = [
      "# Privacy statement",
      "",
      "Huygen stores",
      "what it needs.",
      "",
      "## What we store",
      "",
      "- your name",
      "- your [email address](mailto:privacy@example.com) and more",
    ].join("\n");

    expect(parseLegalText(text)).toEqual([
      { kind: "title", text: [{ text: "Privacy statement" }] },
      { kind: "paragraph", text: [{ text: "Huygen stores what it needs." }] },
      { kind: "heading", text: [{ text: "What we store" }] },
      {
        kind: "list",
        items: [
          [{ text: "your name" }],
          [{ text: "your " }, { text: "email address", href: "mailto:privacy@example.com" }, { text: " and more" }],
        ],
      },
    ]);
  });
});

describe("the legal documents", () => {
  it.each(legalLanguages.flatMap((language) => legalDocuments.map((document) => [language, document] as const)))(
    "exist in %s for %s and start with their title",
    async (language, document) => {
      const blocks = await legalDocument(language, document);

      expect(blocks?.[0]?.kind).toBe("title");
    },
  );

  it("know no other document or language", async () => {
    expect(await legalDocument("de", "privacy")).toBeNull();
    expect(await legalDocument("en", "cookies")).toBeNull();
    expect(await legalDocument("en", "../package")).toBeNull();
  });

  it.each([
    ["en", ["Hetzner", "Amazon SES", "30 days", "European Union", "delete"]],
    ["nl", ["Hetzner", "Amazon SES", "30 dagen", "Europese Unie", "verwijder"]],
  ] as const)("in %s say where the data is, how mail goes out and how long backups are kept", async (language, mentions) => {
    const privacy = JSON.stringify(await legalDocument(language, "privacy"));

    for (const mention of mentions) expect(privacy).toContain(mention);
  });

  it.each([
    ["en", "terms", ["Bold Innovations BV", "beta", "free"]],
    ["nl", "terms", ["Bold Innovations BV", "bèta", "gratis"]],
    ["en", "data-processing-agreement", ["controller", "processor", "Bold Innovations BV"]],
    ["nl", "data-processing-agreement", ["verwerkingsverantwoordelijke", "verwerker", "Bold Innovations BV"]],
  ] as const)("in %s, the %s say what they must", async (language, document, mentions) => {
    const text = JSON.stringify(await legalDocument(language, document));

    for (const mention of mentions) expect(text).toContain(mention);
  });

  it.each([
    ["en", ["free plan", "paid plan", "$9", "€9", "$90", "€90", "per member", "30 days for free", "Link, a company of Stripe", "merchant of record", "VAT", "60 days", "disputes", "end of the paid period", "read only"]],
    ["nl", ["gratis plan", "betaalde plan", "$9", "€9", "$90", "€90", "per lid", "30 dagen gratis", "Link, een bedrijf van Stripe", "merchant of record", "btw", "60 dagen", "geschillen", "einde van de betaalde periode", "alleen lezen"]],
  ] as const)("in %s, the terms describe the plans, who sells them and how cancelling works", async (language, mentions) => {
    const terms = JSON.stringify(await legalDocument(language, "terms"));

    for (const mention of mentions) expect(terms).toContain(mention);
  });

  it.each(["en", "nl"] as const)("in %s, the privacy statement names Stripe for payment data", async (language) => {
    const privacy = JSON.stringify(await legalDocument(language, "privacy"));

    expect(privacy).toContain("Stripe");
  });

  it.each([
    ["en", ["Google and Microsoft accounts", "does not store your events", "Google API Services User Data Policy", "Limited Use", "revokes its access at Google", "deletes all its tokens, which events you approved or ignored and the projects and tasks remembered for suggestions"]],
    ["nl", ["Google- en Microsoft-accounts", "bewaart je afspraken", "Google API Services User Data Policy", "Limited Use", "trekt dan zijn toegang bij Google in", "verwijdert Huygen al zijn tokens, welke afspraken je hebt goedgekeurd of genegeerd en de projecten en taken die voor voorstellen zijn onthouden"]],
  ] as const)("in %s, the privacy statement says what Huygen reads of Google and Microsoft accounts", async (language, mentions) => {
    const privacy = JSON.stringify(await legalDocument(language, "privacy"));

    for (const mention of mentions) expect(privacy).toContain(mention);
  });

  it.each([
    ["en", ["Signing in with GitHub", "does not read your activity at GitHub"]],
    ["nl", ["Inloggen met GitHub", "leest Huygen niets van wat je bij GitHub doet"]],
  ] as const)("in %s, the privacy statement says what Huygen reads of a GitHub account you sign in with", async (language, mentions) => {
    const privacy = JSON.stringify(await legalDocument(language, "privacy"));

    for (const mention of mentions) expect(privacy).toContain(mention);
  });

  it.each([
    ["en", ["does not store your activity", "in the memory of our server for at most 5 minutes", "as soon as you disconnect GitHub", "as soon as you disconnect Linear"]],
    ["nl", ["bewaart je activiteit niet", "hooguit 5 minuten in het geheugen van onze server", "zodra je GitHub ontkoppelt", "zodra je Linear ontkoppelt"]],
  ] as const)("in %s, the privacy statement says how long Huygen keeps the activity it read in memory", async (language, mentions) => {
    const privacy = JSON.stringify(await legalDocument(language, "privacy"));

    for (const mention of mentions) expect(privacy).toContain(mention);
  });

  it.each([
    ["en", ["the text of your prompts, the answers of the agent, code", "the name of the folder", "sessions are kept until you delete them or your account"]],
    ["nl", ["de tekst van je prompts, de antwoorden van de agent, code", "de naam van de map", "sessies blijven bewaard totdat je ze of je account verwijdert"]],
  ] as const)("in %s, the privacy statement says what the plugin for agent sessions sends, never sends and how long they are kept", async (language, mentions) => {
    const privacy = JSON.stringify(await legalDocument(language, "privacy"));

    for (const mention of mentions) expect(privacy).toContain(mention);
  });

  it.each([
    ["en", ["Calendar links", "stores the link, the name of the calendar", "since when the link stopped working", "when you open the time page", "Approving or ignoring a suggestion also reads the calendar again when what was read is older than 5 minutes", "does not store the events", "deletes your links, which events you approved or ignored and the projects and tasks remembered for suggestions", "a calendar link is read at the address you gave"]],
    ["nl", ["Agendalinks", "bewaart de link, de naam van de agenda", "sinds wanneer de link niet meer werkt", "als je de urenpagina opent", "Een voorstel goedkeuren of negeren leest de agenda ook opnieuw als wat gelezen was ouder is dan 5 minuten", "bewaart de afspraken uit de agenda niet", "verwijdert je links, welke afspraken je hebt goedgekeurd of genegeerd en de projecten en taken die voor voorstellen zijn onthouden", "een agendalink wordt gelezen op het adres dat je opgaf"]],
  ] as const)("in %s, the privacy statement says what Huygen stores and reads of a calendar link", async (language, mentions) => {
    const privacy = JSON.stringify(await legalDocument(language, "privacy"));

    for (const mention of mentions) expect(privacy).toContain(mention);
  });

  it.each(legalDocuments)("let the Dutch text of %s prevail, in both languages", async (document) => {
    expect(JSON.stringify(await legalDocument("en", document))).toContain("the Dutch text prevails");
    expect(JSON.stringify(await legalDocument("nl", document))).toContain("de Nederlandse tekst voor");
  });
});
