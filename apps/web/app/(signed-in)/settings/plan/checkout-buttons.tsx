"use client";

import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import type { Interval } from "@/lib/plan-texts";

export interface CheckoutTexts {
  choose: string;
  pay: Record<Interval, string>;
  checkoutFailed: string;
}

export function CheckoutButtons({ texts }: { texts: CheckoutTexts }) {
  const problem = useFormProblem([]);
  const [starting, setStarting] = useState(false);

  async function pay(interval: Interval) {
    setStarting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.workspace.plan.checkout.$post({ json: { interval } });
      if (response.ok) {
        window.location.assign((await response.json()).url);
        return;
      }
      await problem.report(response, texts.checkoutFailed);
    } catch {
      problem.fail(texts.checkoutFailed);
    }
    setStarting(false);
  }

  return (
    <section className="flex flex-col gap-3">
      <p className="text-sm text-stone-600">{texts.choose}</p>
      {problem.formError}
      <div className="flex gap-3">
        {(["month", "year"] as const).map((interval) => (
          <button
            key={interval}
            type="button"
            disabled={starting}
            onClick={() => pay(interval)}
            className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            {texts.pay[interval]}
          </button>
        ))}
      </div>
    </section>
  );
}
