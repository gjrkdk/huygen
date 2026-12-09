import { CredentialsForm } from "../credentials-form";

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  const { next } = await searchParams;
  return <CredentialsForm kind="sign-up" next={typeof next === "string" ? next : undefined} />;
}
