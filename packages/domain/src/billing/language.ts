import { languages } from "@huygen/db";

export { languages };

export type Language = (typeof languages)[number];

export const languageProblem = "Choose English, Dutch, German or French.";

export function isLanguage(value: unknown): value is Language {
  return languages.includes(value as Language);
}

const languageTheLawRequires: Partial<Record<string, Language>> = { FR: "fr" };

export function languageOfNewClient(workspace: { country: string | null; defaultLanguage: Language }) {
  return (workspace.country && languageTheLawRequires[workspace.country]) || workspace.defaultLanguage;
}
