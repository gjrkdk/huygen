"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { returnPath, withReturnPath } from "@/lib/return-path";

const forms = {
  "sign-up": {
    title: "Create your workspace",
    action: "Sign up",
    passwordAutoComplete: "new-password",
    other: { question: "Already have an account?", href: "/sign-in", label: "Sign in" },
  },
  "sign-in": {
    title: "Sign in to Huygen",
    action: "Sign in",
    passwordAutoComplete: "current-password",
    other: { question: "New to Huygen?", href: "/sign-up", label: "Sign up" },
  },
} as const;

const invalidInput = "Enter a valid email address and a password of at least eight characters.";

const fieldNames = ["email", "password"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

export function CredentialsForm({ kind, askedPath }: { kind: keyof typeof forms; askedPath: string | undefined }) {
  const form = forms[kind];
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const json = { email: String(data.get("email")), password: String(data.get("password")) };
    setSubmitting(true);
    problem.clear();
    const response = await browserClient().v1[kind].$post({ json });
    if (response.ok) {
      const next = returnPath(askedPath);
      if (next.startsWith("/api/")) {
        window.location.assign(next);
        return;
      }
      router.replace(next);
      router.refresh();
      return;
    }
    await problem.report(response, invalidInput);
    setSubmitting(false);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">{form.title}</h1>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {problem.formError}
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Email address
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              {...problem.describedBy("email")}
              className={inputClass}
            />
          </label>
          {problem.fieldError("email")}
        </div>
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Password
            <input
              name="password"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete={form.passwordAutoComplete}
              {...problem.describedBy("password")}
              className={inputClass}
            />
          </label>
          {problem.fieldError("password")}
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
        >
          {form.action}
        </button>
      </form>
      <p className="text-sm text-stone-600">
        {form.other.question}{" "}
        <Link href={withReturnPath(form.other.href, askedPath)} className="font-medium text-stone-900 underline">
          {form.other.label}
        </Link>
      </p>
    </main>
  );
}
