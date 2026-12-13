"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDate } from "@huygen/api/format";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { localDateOf } from "@/lib/local-date";

const unexpectedFailure = "The draft could not be finalised. Try again.";

const ecbReferenceRates = "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html";

const buttonClass = "rounded-md border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-100 disabled:opacity-60";

const primaryButtonClass = "rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60";

export function FinaliseDraftInvoice({
  invoiceId,
  datesThatApply,
  laterInvoice,
  clientNeedsVatNumber,
}: {
  invoiceId: string;
  datesThatApply: { invoiceDate: string; dueDate: string };
  laterInvoice: { number: string; invoiceDate: string } | null;
  clientNeedsVatNumber: boolean;
}) {
  const router = useRouter();
  const problem = useFormProblem(["manualRate"]);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [rateCurrencies, setRateCurrencies] = useState<string[]>([]);
  const [manualRate, setManualRate] = useState<Record<string, string>>({});
  const askingForRate = rateCurrencies.length > 0;

  async function finalise() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.invoices[":id"].finalise.$post({
        param: { id: invoiceId },
        query: { today: localDateOf(new Date()) },
        json: askingForRate ? { manualRate } : {},
      });
      if (response.ok) {
        setConfirming(false);
        router.refresh();
      } else if (response.status === 503) {
        const { currencies } = await response.json();
        setRateCurrencies(currencies);
      } else {
        await problem.report(response, unexpectedFailure);
      }
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  function keepAsDraft() {
    setConfirming(false);
    setRateCurrencies([]);
    setManualRate({});
    problem.clear();
  }

  return (
    <div className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      {problem.formError}
      {clientNeedsVatNumber && (
        <p className="text-sm text-amber-800">
          This is a reverse charge invoice, which by law carries the client's VAT number, and the client has none. Add it on{" "}
          <Link href="/clients" className="font-medium underline">
            the client
          </Link>{" "}
          to finalise.
        </p>
      )}
      {confirming ? (
        <form
          aria-label="Finalise the draft"
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void finalise();
          }}
        >
          <p className="text-sm text-stone-600">
            Finalise this draft? It gets the next invoice number, invoice date {formatDate(datesThatApply.invoiceDate)} and
            due date {formatDate(datesThatApply.dueDate)}. After that it can no longer be changed or deleted.
          </p>
          {laterInvoice && (
            <p className="text-sm text-amber-800">
              Invoice {laterInvoice.number} of {formatDate(laterInvoice.invoiceDate)} has a later date than this one. You can
              still finalise.
            </p>
          )}
          {askingForRate && (
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 text-sm text-amber-800">
                The VAT must also be stated in your national currency, but Huygen has no ECB reference rate for{" "}
                {formatDate(datesThatApply.invoiceDate)} and could not get one from the ECB. Look the rate up on{" "}
                <a href={ecbReferenceRates} target="_blank" rel="noreferrer" className="font-medium underline">
                  the ECB's reference rate page
                </a>{" "}
                and enter it here. The invoice records that the rate was entered by hand.
              </legend>
              {rateCurrencies.map((currency) => (
                <label key={currency} className="flex items-center gap-2 text-sm">
                  <span>1 EUR =</span>
                  <input
                    name={currency}
                    inputMode="decimal"
                    required
                    placeholder="1.0914"
                    aria-label={`1 EUR in ${currency}`}
                    value={manualRate[currency] ?? ""}
                    onChange={(event) => setManualRate({ ...manualRate, [currency]: event.target.value })}
                    className="w-32 rounded-md border border-stone-300 px-2 py-1 tabular-nums"
                    {...problem.describedBy("manualRate")}
                  />
                  <span>{currency}</span>
                </label>
              ))}
              {problem.fieldError("manualRate")}
            </fieldset>
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={submitting} className={primaryButtonClass}>
              {askingForRate ? "Finalise at this rate" : "Yes, finalise"}
            </button>
            <button type="button" disabled={submitting} onClick={keepAsDraft} className={buttonClass}>
              Keep as draft
            </button>
          </div>
        </form>
      ) : (
        <div>
          <button type="button" disabled={clientNeedsVatNumber} onClick={() => setConfirming(true)} className={buttonClass}>
            Finalise
          </button>
        </div>
      )}
    </div>
  );
}
