"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { GoogleProblem, startWithGoogle } from "@/lib/continue-with-google";
import { useFormProblem } from "@/lib/form-problem";
import type { GoogleTexts } from "@/lib/google-texts";

const buttonClass =
  "self-start rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

export function SignInMethods({
  methods,
  google,
  texts,
  passwordReset,
}: {
  methods: (keyof GoogleTexts["methods"])[];
  google: boolean;
  texts: GoogleTexts;
  passwordReset: boolean;
}) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [busy, setBusy] = useState(false);
  const linkedToGoogle = methods.includes("google");

  function linkGoogle() {
    return startWithGoogle(texts, problem, setBusy)(() => browserClient().v1.profile["sign-in-methods"].google.$post());
  }

  async function unlinkGoogle() {
    setBusy(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile["sign-in-methods"].google.$delete();
      if (response.ok) router.refresh();
      else await problem.report(response, texts.unlinkFailed);
    } catch {
      problem.fail(texts.unlinkFailed);
    }
    setBusy(false);
  }

  return (
    <section aria-labelledby="sign-in-methods" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="sign-in-methods" className="text-lg font-semibold tracking-tight">
        {texts.waysToSignIn}
      </h2>
      <GoogleProblem message={texts.problem} />
      {problem.formError}
      <ul className="flex flex-col gap-1 text-sm">
        {methods.map((method) => (
          <li key={method}>{texts.methods[method]}</li>
        ))}
      </ul>
      {!methods.includes("password") && passwordReset && (
        <p className="text-sm text-stone-600">
          {texts.setPassword}{" "}
          <Link href="/forgot-password" className="font-medium text-stone-900 underline">
            {texts.forgotPassword}
          </Link>
        </p>
      )}
      {google && !linkedToGoogle && (
        <button type="button" onClick={linkGoogle} disabled={busy} className={buttonClass}>
          {texts.linkGoogle}
        </button>
      )}
      {linkedToGoogle && (
        <button type="button" onClick={unlinkGoogle} disabled={busy} className={buttonClass}>
          {texts.unlinkGoogle}
        </button>
      )}
    </section>
  );
}
