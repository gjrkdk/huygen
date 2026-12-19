"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { GoogleProblem, goToGoogle, googleUnreachable } from "@/lib/continue-with-google";
import { useFormProblem } from "@/lib/form-problem";

type SignInMethod = "password" | "google";

const methodNames: Record<SignInMethod, string> = { password: "Password", google: "Google" };

const unlinkFailed = "Google could not be unlinked. Try again.";

const buttonClass =
  "self-start rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

export function SignInMethods({
  methods,
  google,
  googleProblem,
  passwordReset,
}: {
  methods: SignInMethod[];
  google: boolean;
  googleProblem: string | undefined;
  passwordReset: boolean;
}) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [busy, setBusy] = useState(false);
  const linkedToGoogle = methods.includes("google");

  async function linkGoogle() {
    setBusy(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile["sign-in-methods"].google.$post();
      if (await goToGoogle(response)) return;
      await problem.report(response, googleUnreachable);
    } catch {
      problem.fail(googleUnreachable);
    }
    setBusy(false);
  }

  async function unlinkGoogle() {
    setBusy(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile["sign-in-methods"].google.$delete();
      if (response.ok) router.refresh();
      else await problem.report(response, unlinkFailed);
    } catch {
      problem.fail(unlinkFailed);
    }
    setBusy(false);
  }

  return (
    <section aria-labelledby="sign-in-methods" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="sign-in-methods" className="text-lg font-semibold tracking-tight">
        Ways to sign in
      </h2>
      <GoogleProblem message={googleProblem} />
      {problem.formError}
      <ul className="flex flex-col gap-1 text-sm">
        {methods.map((method) => (
          <li key={method}>{methodNames[method]}</li>
        ))}
      </ul>
      {!methods.includes("password") && passwordReset && (
        <p className="text-sm text-stone-600">
          To sign in with a password too, set one through{" "}
          <Link href="/forgot-password" className="font-medium text-stone-900 underline">
            Forgot your password?
          </Link>
        </p>
      )}
      {google && !linkedToGoogle && (
        <button type="button" onClick={linkGoogle} disabled={busy} className={buttonClass}>
          Link Google
        </button>
      )}
      {linkedToGoogle && (
        <button type="button" onClick={unlinkGoogle} disabled={busy} className={buttonClass}>
          Unlink Google
        </button>
      )}
    </section>
  );
}
