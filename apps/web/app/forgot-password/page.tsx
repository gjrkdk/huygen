import { notFound } from "next/navigation";
import { passwordResetIsAvailable } from "@/lib/password-reset";
import { ForgotPasswordForm } from "./forgot-password-form";

export default async function ForgotPasswordPage() {
  if (!(await passwordResetIsAvailable())) notFound();
  return <ForgotPasswordForm />;
}
