import Link from "next/link";
import { GoogleProblem } from "@/lib/continue-with-google";
import { googleIsOn, googleTexts } from "@/lib/google";
import { isHosted } from "@/lib/hosted";
import { LegalFooter } from "@/lib/legal-links";
import { askedPath, withReturnPath } from "@/lib/return-path";
import { signUpIsOpen } from "@/lib/sign-up";
import { CredentialsForm } from "../credentials-form";

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  const { next, error } = await searchParams;
  const asked = askedPath(next);
  const texts = await googleTexts(error);
  if (await signUpIsOpen()) {
    return (
      <CredentialsForm
        kind="sign-up"
        askedPath={asked}
        linksToOtherForm
        hosted={isHosted()}
        google={await googleIsOn()}
        googleTexts={texts}
      />
    );
  }
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Sign up is closed</h1>
      <GoogleProblem message={texts.problem} />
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
