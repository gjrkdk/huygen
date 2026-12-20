"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import type { SignInProvider } from "@huygen/api";
import { ContinueWithProviders, ProviderProblem, startWithProvider } from "@/lib/continue-with-provider";
import type { SignInProviderTexts } from "@/lib/sign-in-provider-texts";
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
  providers,
  providerTexts,
}: {
  token: string;
  email: string;
  hosted: boolean;
  providers: SignInProvider[];
  providerTexts: SignInProviderTexts;
}) {
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => setHydrated(true), []);

  function continueWith(provider: SignInProvider) {
    const json = hosted ? { agreedToTerms: new FormData(formRef.current!).has(agreementField) } : {};
    return startWithProvider(providerTexts, problem, setSubmitting)(provider, () =>
      browserClient().v1.invitations[":token"][":provider"].$post({ param: { token, provider }, json }),
    );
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
      <ProviderProblem message={providerTexts.problem} />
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
      <ContinueWithProviders providers={providers} texts={providerTexts} onClick={continueWith} disabled={submitting || !hydrated} />
    </form>
  );
}
