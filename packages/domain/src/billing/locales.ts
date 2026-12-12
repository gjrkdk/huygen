import type { Language } from "./language";

export const locales = { en: "en-GB", nl: "nl-NL", de: "de-DE", fr: "fr-FR" } as const satisfies Record<Language, string>;
