import { CredentialsForm } from "../credentials-form";

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next } = await searchParams;
  return <CredentialsForm kind="sign-in" next={typeof next === "string" ? next : undefined} />;
}
