"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { browserClient } from "@/lib/browser-api";

const fallbackProblem = "Your email address could not be confirmed. Try the link again.";

export function ConfirmEmail({ token }: { token: string }) {
  const [problem, setProblem] = useState<string>();
  const asked = useRef(false);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void (async () => {
      const response = await browserClient().v1["email-confirmation"][":token"].$post({ param: { token } });
      if (response.ok) {
        window.location.assign("/");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { error?: unknown };
      setProblem(typeof body.error === "string" ? body.error : fallbackProblem);
    })();
  }, [token]);

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Confirm your email address</h1>
      {problem ? (
        <>
          <p role="alert" className="text-sm text-red-700">
            {problem}
          </p>
          <Link href="/sign-in" className="text-sm font-medium text-stone-900 underline">
            Sign in
          </Link>
        </>
      ) : (
        <p role="status" className="text-sm text-stone-600">
          Confirming your address and signing you in.
        </p>
      )}
    </main>
  );
}
