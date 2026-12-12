import { describe, expect, it } from "vitest";
import { dictionaries, locales } from "./dictionary";
import { languages } from "./language";

describe("the dictionary of document text", () => {
  const english = Object.keys(dictionaries.en).sort();

  it.each(languages)("has exactly the keys of English in %s", (language) => {
    expect(Object.keys(dictionaries[language]).sort()).toEqual(english);
  });

  it.each(languages)("has no empty value and no en dash or em dash in %s", (language) => {
    for (const [key, value] of Object.entries(dictionaries[language])) {
      expect(value, key).not.toBe("");
      expect(value, key).not.toMatch(/[–—]/);
    }
  });

  it.each(languages)("uses the same placeholders as English in %s", (language) => {
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const [key, value] of Object.entries(dictionaries[language])) {
      expect(placeholders(value), key).toEqual(placeholders(dictionaries.en[key as keyof typeof dictionaries.en]));
    }
  });

  it("calls a German credit note a Rechnungskorrektur, never a Gutschrift, which German VAT law reserves for self billing", () => {
    for (const [key, value] of Object.entries(dictionaries.de)) expect(value, key).not.toMatch(/gutschrift/i);
    expect(dictionaries.de.creditNoteTitle).toBe("Rechnungskorrektur {number} für {client}");
  });

  it("maps each language to its locale", () => {
    expect(locales).toEqual({ en: "en-GB", nl: "nl-NL", de: "de-DE", fr: "fr-FR" });
  });
});
