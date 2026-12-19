"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { browserClient } from "@/lib/browser-api";

const fallbackProblem = "Your email address could not be confirmed. Try the link again.";

type Outcome = { kind: "waiting" } | { kind: "confirming" } | { kind: "alreadyConfirmed"; message: string } | { kind: "problem"; message: string };

async function messageOf(response: Response) {
  const body = (await response.json().catch(() => ({}))) as { error?: unknown };
  return typeof body.error === "string" ? body.error : fallbackProblem;
}

function SignInLink() {
  return (
    <Link href="/sign-in" className="text-sm font-medium text-stone-900 underline">
      Sign in
    </Link>
  );
}

export function ConfirmEmail({ token }: { token: string }) {
  const [outcome, setOutcome] = useState<Outcome>({ kind: "waiting" });
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  async function confirm() {
    setOutcome({ kind: "confirming" });
    const response = await browserClient().v1["email-confirmation"][":token"].$post({ param: { token } });
    if (response.ok) {
      window.location.assign("/");
      return;
    }
    const message = await messageOf(response);
    setOutcome(response.status === 409 ? { kind: "alreadyConfirmed", message } : { kind: "problem", message });
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Confirm your email address</h1>
      {outcome.kind === "alreadyConfirmed" ? (
        <>
          <p role="status" className="text-sm text-stone-600">
            {outcome.message}
          </p>
          <SignInLink />
        </>
      ) : outcome.kind === "problem" ? (
        <>
          <p role="alert" className="text-sm text-red-700">
            {outcome.message}
          </p>
          <SignInLink />
        </>
      ) : (
        <>
          <p className="text-sm text-stone-600">Press the button to confirm your address and sign in to your workspace.</p>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={outcome.kind === "confirming" || !hydrated}
            className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            Confirm and sign in
          </button>
        </>
      )}
    </main>
  );
}
