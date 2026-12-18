import { ConfirmEmail } from "./confirm-email";

export default async function ConfirmEmailPage({ params }: PageProps<"/confirm-email/[token]">) {
  return <ConfirmEmail token={(await params).token} />;
}
