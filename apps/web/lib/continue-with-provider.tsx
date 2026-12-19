"use client";

import type { SignInProvider } from "@huygen/api";
import type { SignInProviderTexts } from "./sign-in-provider-texts";

interface ReportsProblems {
  clear: () => void;
  fail: (message: string) => void;
  report: (response: Response, fallback: string) => Promise<void>;
}

export function startWithProvider(texts: SignInProviderTexts, problem: ReportsProblems, setBusy: (busy: boolean) => void) {
  return async (provider: SignInProvider, start: () => Promise<Response>) => {
    setBusy(true);
    problem.clear();
    try {
      const response = await start();
      if (response.ok) {
        const { redirectTo } = (await response.json()) as { redirectTo: string };
        window.location.assign(redirectTo);
        return;
      }
      await problem.report(response, texts.unreachable[provider]);
    } catch {
      problem.fail(texts.unreachable[provider]);
    }
    setBusy(false);
  };
}

export function ContinueWithProviders({
  providers,
  texts,
  onClick,
  disabled,
}: {
  providers: SignInProvider[];
  texts: SignInProviderTexts;
  onClick: (provider: SignInProvider) => void;
  disabled: boolean;
}) {
  return (
    providers.length > 0 && (
      <div className="flex flex-col gap-4">
        <p className="text-center text-sm text-stone-500">{texts.or}</p>
        {providers.map((provider) => (
          <button
            key={provider}
            type="button"
            onClick={() => onClick(provider)}
            disabled={disabled}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60"
          >
            {texts.continueWith[provider]}
          </button>
        ))}
      </div>
    )
  );
}

export function ProviderProblem({ message }: { message: string | undefined }) {
  return (
    message && (
      <p role="alert" className="text-sm text-red-700">
        {message}
      </p>
    )
  );
}
