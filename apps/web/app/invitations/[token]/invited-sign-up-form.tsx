"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { ContinueWithGoogle, GoogleProblem, goToGoogle, googleUnreachable } from "@/lib/continue-with-google";
import { useFormProblem } from "@/lib/form-problem";
import { agreementField, TermsAgreement } from "@/lib/terms-agreement";
import { startPath } from "@/lib/return-path";

const fieldNames = ["name", "email", "password", agreementField] as const;

const invalidInput = "Enter your name, the invited email address and a password of at least eight characters.";

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

export function InvitedSignUpForm({
  token,
  email,
  hosted,
  google,
  googleProblem,
}: {
  token: string;
  email: string;
  hosted: boolean;
  google: boolean;
  googleProblem: string | undefined;
}) {
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => setHydrated(true), []);

  async function continueWithGoogle() {
    setSubmitting(true);
    problem.clear();
    try {
      const json = hosted ? { agreedToTerms: new FormData(formRef.current!).has(agreementField) } : {};
      const response = await browserClient().v1.invitations[":token"].google.$post({ param: { token }, json });
      if (await goToGoogle(response)) return;
      await problem.report(response, googleUnreachable);
    } catch {
      problem.fail(googleUnreachable);
    }
    setSubmitting(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const json = {
      name: String(data.get("name")),
      email: String(data.get("email")),
      password: String(data.get("password")),
      ...(hosted ? { agreedToTerms: data.has(agreementField) } : {}),
    };
    setSubmitting(true);
    problem.clear();
    const response = await browserClient().v1.invitations[":token"]["sign-up"].$post({ param: { token }, json });
    if (response.ok) {
      window.location.assign(startPath);
      return;
    }
    await problem.report(response, invalidInput);
    setSubmitting(false);
  }

  return (
    <form ref={formRef} onSubmit={submit} className="flex flex-col gap-4">
      <GoogleProblem message={googleProblem} />
      {problem.formError}
      <div className="flex flex-col gap-1">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Your name
          <input name="name" required maxLength={100} autoComplete="name" {...problem.describedBy("name")} className={inputClass} />
        </label>
        {problem.fieldError("name")}
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Email address
          <input
            name="email"
            type="email"
            required
            defaultValue={email}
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
            autoComplete="new-password"
            {...problem.describedBy("password")}
            className={inputClass}
          />
        </label>
        {problem.fieldError("password")}
      </div>
      {hosted && <TermsAgreement describedBy={problem.describedBy(agreementField)} error={problem.fieldError(agreementField)} />}
      <button
        type="submit"
        disabled={submitting || !hydrated}
        className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Join the workspace
      </button>
      {google && <ContinueWithGoogle onClick={continueWithGoogle} disabled={submitting || !hydrated} />}
    </form>
  );
}
