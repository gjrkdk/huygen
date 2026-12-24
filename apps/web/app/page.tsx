import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { serverClient } from "@/lib/api";
import { homeTextsFor } from "@/lib/home-texts";
import { isHosted } from "@/lib/hosted";
import { legalLanguages, legalPath } from "@/lib/legal-links";
import { startPath } from "@/lib/return-path";
import { redirectToSignIn } from "@/lib/sign-in";

const sourceCodeAddress = "https://github.com/gjrkdk/huygen";

async function homeTexts() {
  return homeTextsFor((await headers()).get("accept-language"));
}

export async function generateMetadata(): Promise<Metadata> {
  if (!isHosted()) return {};
  const { title, description } = await homeTexts();
  return { title, description };
}

export default async function HomePage() {
  const client = await serverClient();
  const session = await client.v1.session.$get();
  if (session.ok) redirect(startPath);
  if (!isHosted()) return redirectToSignIn();
  const { language, title, description, calendar, signUp, signIn, sourceCode } = await homeTexts();
  const { titles } = legalLanguages[language];

  return (
    <main lang={language} className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6 py-12">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm leading-6 text-stone-600">{description}</p>
      </div>
      <section aria-labelledby="calendar" className="flex flex-col gap-2">
        <h2 id="calendar" className="text-lg font-semibold tracking-tight">
          {calendar.heading}
        </h2>
        <p className="text-sm leading-6 text-stone-600">{calendar.explanation}</p>
      </section>
      <div className="flex items-center gap-4 text-sm font-medium">
        <Link href="/sign-up" className="rounded-md bg-stone-900 px-3 py-2 text-white hover:bg-stone-700">
          {signUp}
        </Link>
        <Link href="/sign-in" className="text-stone-900 underline">
          {signIn}
        </Link>
      </div>
      <footer className="flex flex-wrap gap-x-4 gap-y-1 border-t border-stone-200 pt-4 text-xs text-stone-500">
        <Link href={legalPath(language, "privacy")} className="underline hover:text-stone-900">
          {titles.privacy}
        </Link>
        <Link href={legalPath(language, "terms")} className="underline hover:text-stone-900">
          {titles.terms}
        </Link>
        <a href={sourceCodeAddress} className="underline hover:text-stone-900">
          {sourceCode}
        </a>
      </footer>
    </main>
  );
}
