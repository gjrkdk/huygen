"use client";

import { browserClient } from "@/lib/browser-api";
import { useStripeRedirect } from "@/lib/stripe-redirect";
import type { Interval } from "@/lib/plan-texts";

export interface CheckoutTexts {
  choose: string;
  pay: Record<Interval, string>;
  checkoutFailed: string;
}

export function CheckoutButtons({ texts }: { texts: CheckoutTexts }) {
  const { formError, redirecting, redirectTo } = useStripeRedirect(texts.checkoutFailed);

  return (
    <section className="flex flex-col gap-3">
      <p className="text-sm text-stone-600">{texts.choose}</p>
      {formError}
      <div className="flex gap-3">
        {(["month", "year"] as const).map((interval) => (
          <button
            key={interval}
            type="button"
            disabled={redirecting}
            onClick={() => redirectTo(() => browserClient().v1.workspace.plan.checkout.$post({ json: { interval } }))}
            className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            {texts.pay[interval]}
          </button>
        ))}
      </div>
    </section>
  );
}
