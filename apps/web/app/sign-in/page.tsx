import { askedPath } from "@/lib/return-path";
import { CredentialsForm } from "../credentials-form";

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return <CredentialsForm kind="sign-in" askedPath={askedPath((await searchParams).next)} />;
}
