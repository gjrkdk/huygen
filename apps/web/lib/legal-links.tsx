import Link from "next/link";
import type { ReactNode } from "react";

export const legalLanguages = {
  en: {
    name: "English",
    navigation: "Legal",
    titles: { terms: "Terms", privacy: "Privacy statement", "data-processing-agreement": "Data processing agreement" },
  },
  nl: {
    name: "Nederlands",
    navigation: "Juridisch",
    titles: { terms: "Voorwaarden", privacy: "Privacyverklaring", "data-processing-agreement": "Verwerkersovereenkomst" },
  },
} as const;

export type LegalLanguage = keyof typeof legalLanguages;
export type LegalDocumentName = keyof (typeof legalLanguages)["en"]["titles"];

export function legalPath(language: LegalLanguage, document: LegalDocumentName) {
  return `/legal/${language}/${document}`;
}

export function LegalLinks({ language = "en" }: { language?: LegalLanguage | undefined }) {
  const { navigation, titles } = legalLanguages[language];
  return (
    <nav aria-label={navigation} className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
      {(Object.keys(titles) as LegalDocumentName[]).map((document) => (
        <Link key={document} href={legalPath(language, document)} className="underline hover:text-stone-900">
          {titles[document]}
        </Link>
      ))}
    </nav>
  );
}

export function LegalFooter({ language }: { language?: LegalLanguage | undefined }) {
  return (
    <footer className="border-t border-stone-200 pt-4">
      <LegalLinks language={language} />
    </footer>
  );
}

export function LegalSection({ children }: { children?: ReactNode }) {
  return (
    <section aria-labelledby="legal" className="flex flex-col gap-2 border-t border-stone-200 pt-6">
      <h2 id="legal" className="text-lg font-semibold tracking-tight">
        Terms and privacy
      </h2>
      {children}
      <LegalLinks />
    </section>
  );
}
