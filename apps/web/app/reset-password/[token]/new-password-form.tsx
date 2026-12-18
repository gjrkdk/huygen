"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const fieldNames = ["password"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

export function NewPasswordForm({ token }: { token: string }) {
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => setHydrated(true), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password"));
    setSubmitting(true);
    problem.clear();
    const response = await browserClient().v1["password-reset"][":token"].$post({ param: { token }, json: { password } });
    if (response.ok) setDone(true);
    else await problem.report(response, "Choose a password of at least eight characters.");
    setSubmitting(false);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
        <p className="text-sm text-stone-600">Setting it signs you out everywhere.</p>
      </div>
      {done ? (
        <p role="status" className="text-sm text-stone-900">
          Your new password is set. Sign in with it.
        </p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          {problem.formError}
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-sm font-medium">
              New password
              <input
                name="password"
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                {...problem.describedBy("password")}
                className={inputClass}
              />
            </label>
            {problem.fieldError("password")}
          </div>
          <button
            type="submit"
            disabled={submitting || !hydrated}
            className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            Set the new password
          </button>
        </form>
      )}
      <Link href={done ? "/sign-in" : "/forgot-password"} className="text-sm font-medium text-stone-900 underline">
        {done ? "Sign in" : "Ask for a new link"}
      </Link>
    </main>
  );
}
