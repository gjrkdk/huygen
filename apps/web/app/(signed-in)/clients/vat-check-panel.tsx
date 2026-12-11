"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { vatCheckNotice } from "./client-notices";

export interface VatCheck {
  valid: boolean;
  checkedAt: string;
  consultationNumber: string | null;
  name: string | null;
  address: string | null;
}

export type VatWarning = "vat_invalid" | "vat_unavailable";

export const vatWarningMessages: Record<VatWarning, string> = {
  vat_invalid: "VIES says this VAT number is not valid. The client is saved.",
  vat_unavailable: "VIES could not be reached, so the VAT number was not checked. The client is saved.",
};

export function VatCheckPanel({ clientId, vatNumber, vatCheck, viesChecksApply }: { clientId: string; vatNumber: string | null; vatCheck: VatCheck | null; viesChecksApply: boolean }) {
  const router = useRouter();
  const [warning, setWarning] = useState<VatWarning | null>(null);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState(false);

  async function checkAgain() {
    setChecking(true);
    setFailed(false);
    setWarning(null);
    try {
      const response = await browserClient().v1.clients[":id"]["vat-check"].$post({ param: { id: clientId } });
      if (!response.ok) return setFailed(true);
      setWarning((await response.json()).vatWarning);
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setChecking(false);
    }
  }

  return (
    <section aria-label="VIES check" className="flex flex-col gap-2 text-sm">
      <h3 className="font-medium">VIES check</h3>
      {vatCheck ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-stone-500">Result</dt>
          <dd>{vatCheck.valid ? "Valid" : "Invalid"}</dd>
          <dt className="text-stone-500">Checked</dt>
          <dd>{new Date(vatCheck.checkedAt).toLocaleString()}</dd>
          <dt className="text-stone-500">Consultation number</dt>
          <dd>{vatCheck.consultationNumber ?? "None"}</dd>
          <dt className="text-stone-500">Name</dt>
          <dd>{vatCheck.name ?? "None returned"}</dd>
          <dt className="text-stone-500">Address</dt>
          <dd className="whitespace-pre-line">{vatCheck.address ?? "None returned"}</dd>
        </dl>
      ) : (
        <p className="text-stone-500">Not checked.</p>
      )}
      {warning && (
        <p role="alert" className="text-amber-800">
          {vatWarningMessages[warning]}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-red-700">
          The check could not be run. Try again.
        </p>
      )}
      {vatCheckNotice(viesChecksApply) && <p className="text-stone-500">{vatCheckNotice(viesChecksApply)}</p>}
      {vatNumber && viesChecksApply && (
        <button
          type="button"
          onClick={checkAgain}
          disabled={checking}
          className="self-start rounded-md border border-stone-300 px-3 py-1.5 font-medium hover:bg-stone-100 disabled:opacity-60"
        >
          Check again
        </button>
      )}
    </section>
  );
}
