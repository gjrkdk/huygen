"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import type { SignInProvider } from "@huygen/api";
import { ContinueWithProviders, ProviderProblem, startWithProvider } from "@/lib/continue-with-provider";
import type { SignInProviderTexts } from "@/lib/sign-in-provider-texts";
import { useFormProblem } from "@/lib/form-problem";
import { LegalFooter } from "@/lib/legal-links";
import { agreementField, TermsAgreement } from "@/lib/terms-agreement";
import { returnPath, withReturnPath } from "@/lib/return-path";

const forms = {
  "sign-up": {
    title: "Create your workspace",
    action: "Sign up",
    passwordAutoComplete: "new-password",
    asksName: true,
    invalidInput: "Enter your name, a valid email address and a password of at least eight characters.",
    other: { question: "Already have an account?", href: "/sign-in", label: "Sign in" },
  },
  "sign-in": {
    title: "Sign in to Huygen",
    action: "Sign in",
    passwordAutoComplete: "current-password",
    asksName: false,
    invalidInput: "Enter a valid email address and a password of at least eight characters.",
    other: { question: "New to Huygen?", href: "/sign-up", label: "Sign up" },
  },
} as const;

const fieldNames = ["name", "email", "password", agreementField] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

export function CredentialsForm({
  kind,
  askedPath,
  linksToOtherForm,
  linksToPasswordReset = false,
  hosted,
  providers,
  providerTexts,
}: {
  kind: keyof typeof forms;
  askedPath: string | undefined;
  linksToOtherForm: boolean;
  linksToPasswordReset?: boolean;
  hosted: boolean;
  providers: SignInProvider[];
  providerTexts: SignInProviderTexts;
}) {
  const form = forms[kind];
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [confirmationSent, setConfirmationSent] = useState<string>();
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string>();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => setHydrated(true), []);

  async function resendConfirmation() {
    setSubmitting(true);
    const response = await browserClient().v1["email-confirmation"].$post({ json: { email: unconfirmedEmail! } });
    if (response.ok) {
      setConfirmationSent((await response.json()).message);
      setUnconfirmedEmail(undefined);
      problem.clear();
    } else await problem.report(response, form.invalidInput);
    setSubmitting(false);
  }

  function continueWith(provider: SignInProvider) {
    const next = returnPath(askedPath);
    const param = { provider };
    return startWithProvider(providerTexts, problem, setSubmitting)(provider, () =>
      kind === "sign-up"
        ? browserClient().v1["sign-up"][":provider"].$post({
            param,
            json: { next, ...(hosted ? { agreedToTerms: new FormData(formRef.current!).has(agreementField) } : {}) },
          })
        : browserClient().v1["sign-in"][":provider"].$post({ param, json: { next } }),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const credentials = { email: String(data.get("email")), password: String(data.get("password")) };
    setSubmitting(true);
    problem.clear();
    setUnconfirmedEmail(undefined);
    const response =
      kind === "sign-up"
        ? await browserClient().v1["sign-up"].$post({
            json: { name: String(data.get("name")), ...credentials, ...(hosted ? { agreedToTerms: data.has(agreementField) } : {}) },
          })
        : await browserClient().v1["sign-in"].$post({ json: credentials });
    if (response.status === 202) {
      setConfirmationSent((await response.json()).message);
      return;
    }
    if (response.ok) {
      window.location.assign(returnPath(askedPath));
      return;
    }
    if (response.status === 403 && kind === "sign-in") setUnconfirmedEmail(credentials.email);
    await problem.report(response, form.invalidInput);
    setSubmitting(false);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">{form.title}</h1>
      {confirmationSent ? (
        <p role="status" className="text-sm text-stone-900">
          {confirmationSent}
        </p>
      ) : (
        <form ref={formRef} onSubmit={submit} className="flex flex-col gap-4">
          <ProviderProblem message={providerTexts.problem} />
          {problem.formError}
          {unconfirmedEmail && (
            <button
              type="button"
              onClick={resendConfirmation}
              disabled={submitting}
              className="self-start text-sm font-medium text-stone-900 underline disabled:opacity-60"
            >
              Send the link again
            </button>
          )}
          {form.asksName && (
            <div className="flex flex-col gap-1">
              <label className="flex flex-col gap-1 text-sm font-medium">
                Your name
                <input name="name" required maxLength={100} autoComplete="name" {...problem.describedBy("name")} className={inputClass} />
              </label>
              {problem.fieldError("name")}
            </div>
          )}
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
            {linksToPasswordReset && (
              <Link href="/forgot-password" className="self-start text-sm text-stone-600 underline">
                Forgot your password?
              </Link>
            )}
          </div>
          {hosted && form.asksName && (
            <TermsAgreement describedBy={problem.describedBy(agreementField)} error={problem.fieldError(agreementField)} />
          )}
          <button
            type="submit"
            disabled={submitting || !hydrated}
            className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            {form.action}
          </button>
          <ContinueWithProviders providers={providers} texts={providerTexts} onClick={continueWith} disabled={submitting || !hydrated} />
        </form>
      )}
      {linksToOtherForm && (
        <p className="text-sm text-stone-600">
          {form.other.question}{" "}
          <Link href={withReturnPath(form.other.href, askedPath)} className="font-medium text-stone-900 underline">
            {form.other.label}
          </Link>
        </p>
      )}
      {hosted && <LegalFooter />}
    </main>
  );
}
