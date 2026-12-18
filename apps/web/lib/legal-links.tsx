import Link from "next/link";

export const legalTitles = {
  en: { terms: "Terms", privacy: "Privacy statement", "data-processing-agreement": "Data processing agreement" },
  nl: { terms: "Voorwaarden", privacy: "Privacyverklaring", "data-processing-agreement": "Verwerkersovereenkomst" },
} as const;

export type LegalLanguage = keyof typeof legalTitles;
export type LegalDocumentName = keyof (typeof legalTitles)["en"];

export function legalPath(language: LegalLanguage, document: LegalDocumentName) {
  return `/legal/${language}/${document}`;
}

export function LegalLinks({ language = "en" }: { language?: LegalLanguage }) {
  const titles = legalTitles[language];
  return (
    <nav aria-label={language === "nl" ? "Juridisch" : "Legal"} className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
      {(Object.keys(titles) as LegalDocumentName[]).map((document) => (
        <Link key={document} href={legalPath(language, document)} className="underline hover:text-stone-900">
          {titles[document]}
        </Link>
      ))}
    </nav>
  );
}

export function BetaNotice() {
  return (
    <p role="note" className="bg-amber-50 px-6 py-2 text-center text-sm text-amber-900">
      Huygen is in beta and free for now.
    </p>
  );
}
