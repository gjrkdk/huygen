"use client";

import type { GoogleTexts } from "./google-texts";

interface ReportsProblems {
  clear: () => void;
  fail: (message: string) => void;
  report: (response: Response, fallback: string) => Promise<void>;
}

export function startWithGoogle(texts: GoogleTexts, problem: ReportsProblems, setBusy: (busy: boolean) => void) {
  return async (start: () => Promise<Response>) => {
    setBusy(true);
    problem.clear();
    try {
      const response = await start();
      if (response.ok) {
        const { redirectTo } = (await response.json()) as { redirectTo: string };
        window.location.assign(redirectTo);
        return;
      }
      await problem.report(response, texts.unreachable);
    } catch {
      problem.fail(texts.unreachable);
    }
    setBusy(false);
  };
}

export function ContinueWithGoogle({ texts, onClick, disabled }: { texts: GoogleTexts; onClick: () => void; disabled: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-center text-sm text-stone-500">{texts.or}</p>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60"
      >
        {texts.continueWithGoogle}
      </button>
    </div>
  );
}

export function GoogleProblem({ message }: { message: string | undefined }) {
  return (
    message && (
      <p role="alert" className="text-sm text-red-700">
        {message}
      </p>
    )
  );
}
