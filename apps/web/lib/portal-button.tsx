"use client";

import { browserClient } from "@/lib/browser-api";
import { useStripeRedirect } from "@/lib/stripe-redirect";

export interface PortalTexts {
  openPortal: string;
  portalFailed: string;
}

export function PortalButton({ texts }: { texts: PortalTexts }) {
  const { formError, redirecting, redirectTo } = useStripeRedirect(texts.portalFailed);

  return (
    <div className="flex flex-col items-start gap-2">
      {formError}
      <button
        type="button"
        disabled={redirecting}
        onClick={() => redirectTo(() => browserClient().v1.workspace.plan.portal.$post())}
        className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-50 disabled:opacity-60"
      >
        {texts.openPortal}
      </button>
    </div>
  );
}
