import { notFound } from "next/navigation";
import { passwordResetIsAvailable } from "@/lib/password-reset";
import { NewPasswordForm } from "./new-password-form";

export default async function ResetPasswordPage({ params }: PageProps<"/reset-password/[token]">) {
  if (!(await passwordResetIsAvailable())) notFound();
  return <NewPasswordForm token={(await params).token} />;
}
