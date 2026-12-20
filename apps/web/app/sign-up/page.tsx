import Link from "next/link";
import { ProviderProblem } from "@/lib/continue-with-provider";
import { signInProvidersOn, signInProviderTexts } from "@/lib/sign-in-providers";
import { isHosted } from "@/lib/hosted";
import { LegalFooter } from "@/lib/legal-links";
import { askedPath, withReturnPath } from "@/lib/return-path";
import { signUpIsOpen } from "@/lib/sign-up";
import { CredentialsForm } from "../credentials-form";

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  const { next, provider, error } = await searchParams;
  const asked = askedPath(next);
  const texts = await signInProviderTexts({ provider, error });
  if (await signUpIsOpen()) {
    return (
      <CredentialsForm
        kind="sign-up"
        askedPath={asked}
        linksToOtherForm
        hosted={isHosted()}
        providers={await signInProvidersOn()}
        providerTexts={texts}
      />
    );
  }
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Sign up is closed</h1>
      <ProviderProblem message={texts.problem} />
      <p className="text-sm text-stone-600">
        This server takes new accounts through an invitation only. Ask someone in a workspace to invite you; the link in the invitation
        lets you create your account.
      </p>
      <p className="text-sm text-stone-600">
        Already have an account?{" "}
        <Link href={withReturnPath("/sign-in", asked)} className="font-medium text-stone-900 underline">
          Sign in
        </Link>
      </p>
      {isHosted() && <LegalFooter />}
    </main>
  );
}
