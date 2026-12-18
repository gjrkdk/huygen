import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Fragment } from "react";
import { isHosted } from "@/lib/hosted";
import { legalDocument, type Block, type Span } from "@/lib/legal-documents";
import { LegalLinks, legalPath, legalTitles, type LegalDocumentName, type LegalLanguage } from "@/lib/legal-links";

const otherLanguage = { en: { language: "nl", label: "Nederlands" }, nl: { language: "en", label: "English" } } as const;

function Text({ spans }: { spans: Span[] }) {
  return spans.map((span, index) =>
    span.href ? (
      <Link key={index} href={span.href} className="font-medium text-stone-900 underline">
        {span.text}
      </Link>
    ) : (
      <Fragment key={index}>{span.text}</Fragment>
    ),
  );
}

function LegalBlock({ block }: { block: Block }) {
  switch (block.kind) {
    case "title":
      return (
        <h1 className="text-2xl font-semibold tracking-tight">
          <Text spans={block.text} />
        </h1>
      );
    case "heading":
      return (
        <h2 className="pt-4 text-lg font-semibold tracking-tight">
          <Text spans={block.text} />
        </h2>
      );
    case "subheading":
      return (
        <h3 className="font-semibold">
          <Text spans={block.text} />
        </h3>
      );
    case "paragraph":
      return (
        <p>
          <Text spans={block.text} />
        </p>
      );
    case "list":
      return (
        <ul className="flex list-disc flex-col gap-1 pl-5">
          {block.items.map((item, index) => (
            <li key={index}>
              <Text spans={item} />
            </li>
          ))}
        </ul>
      );
  }
}

export default async function LegalPage({ params }: PageProps<"/legal/[language]/[document]">) {
  await connection();
  if (!isHosted()) notFound();
  const { language, document } = await params;
  const blocks = await legalDocument(language, document);
  if (!blocks) notFound();
  const other = otherLanguage[language as LegalLanguage];

  return (
    <main lang={language} className="mx-auto flex max-w-2xl flex-col gap-3 px-6 py-12 text-sm leading-6 text-stone-700">
      <Link href={legalPath(other.language, document as LegalDocumentName)} lang={other.language} className="self-end text-sm underline">
        {other.label}
      </Link>
      {blocks.map((block, index) => (
        <LegalBlock key={index} block={block} />
      ))}
      <footer className="mt-8 border-t border-stone-200 pt-4">
        <LegalLinks language={language as LegalLanguage} />
      </footer>
    </main>
  );
}

export async function generateMetadata({ params }: PageProps<"/legal/[language]/[document]">) {
  const { language, document } = await params;
  const titles = legalTitles[language as LegalLanguage] as Record<string, string> | undefined;
  return { title: titles?.[document] ? `${titles[document]} · Huygen` : "Huygen" };
}
