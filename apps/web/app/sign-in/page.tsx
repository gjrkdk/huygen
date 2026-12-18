import { isHosted } from "@/lib/hosted";
import { askedPath } from "@/lib/return-path";
import { passwordResetIsAvailable } from "@/lib/password-reset";
import { signUpIsOpen } from "@/lib/sign-up";
import { CredentialsForm } from "../credentials-form";

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <CredentialsForm
      kind="sign-in"
      askedPath={askedPath((await searchParams).next)}
      linksToOtherForm={await signUpIsOpen()}
      linksToPasswordReset={await passwordResetIsAvailable()}
      hosted={isHosted()}
    />
  );
}
