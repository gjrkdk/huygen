"use client";

import type { SignInProvider } from "@huygen/api";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { ProviderProblem, startWithProvider } from "@/lib/continue-with-provider";
import { useFormProblem } from "@/lib/form-problem";
import type { SignInProviderTexts } from "@/lib/sign-in-provider-texts";

const buttonClass =
  "self-start rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

export function SignInMethods({
  methods,
  providers,
  texts,
  passwordReset,
}: {
  methods: (keyof SignInProviderTexts["methods"])[];
  providers: SignInProvider[];
  texts: SignInProviderTexts;
  passwordReset: boolean;
}) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [busy, setBusy] = useState(false);
  const linked = methods.filter((method): method is SignInProvider => method !== "password");
  const linkable = providers.filter((provider) => !methods.includes(provider));

  function link(provider: SignInProvider) {
    return startWithProvider(texts, problem, setBusy)(provider, () =>
      browserClient().v1.profile["sign-in-methods"][":provider"].$post({ param: { provider } }),
    );
  }

  async function unlink(provider: SignInProvider) {
    setBusy(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile["sign-in-methods"][":provider"].$delete({ param: { provider } });
      if (response.ok) router.refresh();
      else await problem.report(response, texts.unlinkFailed[provider]);
    } catch {
      problem.fail(texts.unlinkFailed[provider]);
    }
    setBusy(false);
  }

  return (
    <section aria-labelledby="sign-in-methods" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="sign-in-methods" className="text-lg font-semibold tracking-tight">
        {texts.waysToSignIn}
      </h2>
      <ProviderProblem message={texts.problem} />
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
      {linkable.map((provider) => (
        <button key={provider} type="button" onClick={() => link(provider)} disabled={busy} className={buttonClass}>
          {texts.link[provider]}
        </button>
      ))}
      {linked.map((provider) => (
        <button key={provider} type="button" onClick={() => unlink(provider)} disabled={busy} className={buttonClass}>
          {texts.unlink[provider]}
        </button>
      ))}
    </section>
  );
}
