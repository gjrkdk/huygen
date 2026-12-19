import { signInProvidersOn, signInProviderTexts } from "@/lib/sign-in-providers";
import { isHosted } from "@/lib/hosted";
import { askedPath } from "@/lib/return-path";
import { passwordResetIsAvailable } from "@/lib/password-reset";
import { signUpIsOpen } from "@/lib/sign-up";
import { CredentialsForm } from "../credentials-form";

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, provider, error } = await searchParams;
  return (
    <CredentialsForm
      kind="sign-in"
      askedPath={askedPath(next)}
      providers={await signInProvidersOn()}
      providerTexts={await signInProviderTexts({ provider, error })}
      linksToOtherForm={await signUpIsOpen()}
      linksToPasswordReset={await passwordResetIsAvailable()}
      hosted={isHosted()}
    />
  );
}
