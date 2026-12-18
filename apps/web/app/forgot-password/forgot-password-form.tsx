"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const fieldNames = ["email"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

export function ForgotPasswordForm() {
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [sent, setSent] = useState<string>();

  useEffect(() => setHydrated(true), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));
    setSubmitting(true);
    problem.clear();
    const response = await browserClient().v1["password-reset"].$post({ json: { email } });
    if (response.ok) setSent((await response.json()).message);
    else await problem.report(response, "Enter a valid email address.");
    setSubmitting(false);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
        <p className="text-sm text-stone-600">Enter the email address of your account and we send it a link to choose a new password.</p>
      </div>
      {sent ? (
        <p role="status" className="text-sm text-stone-900">
          {sent}
        </p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          {problem.formError}
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Email address
              <input name="email" type="email" required autoComplete="email" {...problem.describedBy("email")} className={inputClass} />
            </label>
            {problem.fieldError("email")}
          </div>
          <button
            type="submit"
            disabled={submitting || !hydrated}
            className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            Send link
          </button>
        </form>
      )}
      <Link href="/sign-in" className="text-sm font-medium text-stone-900 underline">
        Back to sign in
      </Link>
    </main>
  );
}
