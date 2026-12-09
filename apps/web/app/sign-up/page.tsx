import { askedPath } from "@/lib/return-path";
import { CredentialsForm } from "../credentials-form";

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  return <CredentialsForm kind="sign-up" askedPath={askedPath((await searchParams).next)} />;
}
