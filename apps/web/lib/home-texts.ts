import { browserLanguageOf } from "@huygen/api";
import type { LegalLanguage } from "./legal-links";

const english = {
  language: "en" as LegalLanguage,
  title: "Huygen: time tracking and invoicing",
  description: "Track your hours, turn them into invoices and get paid. Open source, hosted by Bold Innovations BV.",
  calendar: {
    heading: "Hours suggested from your calendar",
    explanation:
      "Connect Google Calendar and Huygen suggests hours from your own events. It only reads, stores no events, and nothing becomes an hour until you approve it.",
  },
  signUp: "Sign up",
  signIn: "Sign in",
  sourceCode: "Source code",
};

export type HomeTexts = typeof english;

const dutch: HomeTexts = {
  language: "nl",
  title: "Huygen: tijdregistratie en facturatie",
  description: "Registreer je uren, maak er facturen van en krijg betaald. Open source, gehost door Bold Innovations BV.",
  calendar: {
    heading: "Uren voorgesteld uit je agenda",
    explanation:
      "Koppel Google Agenda en Huygen stelt uren voor uit je eigen afspraken. Huygen leest alleen, bewaart geen afspraken, en niets wordt een uur totdat jij het goedkeurt.",
  },
  signUp: "Aanmelden",
  signIn: "Inloggen",
  sourceCode: "Broncode",
};

export function homeTextsFor(acceptLanguage: string | null): HomeTexts {
  return browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
}
