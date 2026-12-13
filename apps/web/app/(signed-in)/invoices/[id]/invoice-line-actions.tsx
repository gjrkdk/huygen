"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { InvoiceLine } from "@huygen/api/client";
import { decimalOfMinorUnits, formatMinutes, minorUnitsFrom } from "@huygen/api/format";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { invalidHourlyRate, invalidUnitPrice } from "@/lib/money";

const fieldNames = ["description", "duration", "rate", "quantity", "unitPrice", "vatRate"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1 aria-invalid:border-red-700";
const buttonClass = "rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60";

function moved(lineIds: string[], from: number, to: number) {
  const order = [...lineIds];
  const [lineId] = order.splice(from, 1);
  order.splice(to, 0, lineId!);
  return order;
}

export function InvoiceLineActions({
  invoiceId,
  line,
  lineIds,
  rateIsFixed,
  today,
}: {
  invoiceId: string;
  line: InvoiceLine;
  lineIds: string[];
  rateIsFixed: boolean;
  today: string;
}) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const index = lineIds.indexOf(line.id);
  const param = { id: invoiceId, lineId: line.id };
  const query = { today };

  async function send(request: () => Promise<Response>, unexpectedFailure: string) {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await request();
      if (response.ok) {
        setEditing(false);
        setConfirmingDelete(false);
        router.refresh();
      } else {
        await problem.report(response, unexpectedFailure);
      }
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  function changeOf(data: FormData) {
    const common = {
      description: String(data.get("description")),
      ...(!rateIsFixed && { vatRate: String(data.get("vatRate")) }),
    };
    if (line.kind === "manual") {
      const { currency } = line.unitPrice;
      const amount = minorUnitsFrom(String(data.get("unitPrice")), currency);
      if (amount === undefined) return problem.failField("unitPrice", invalidUnitPrice(currency));
      return { ...common, quantity: String(data.get("quantity")), unitPrice: { amount, currency } };
    }
    const { currency } = line.rate;
    const amount = minorUnitsFrom(String(data.get("rate")), currency);
    if (amount === undefined) return problem.failField("rate", invalidHourlyRate(currency));
    return { ...common, duration: String(data.get("duration")), rate: { amount, currency } };
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const json = changeOf(new FormData(event.currentTarget));
    if (!json) return;
    return send(
      () => browserClient().v1.invoices[":id"].lines[":lineId"].$patch({ param, query, json }),
      "The line could not be changed. Try again.",
    );
  }

  function move(to: number) {
    return send(
      () =>
        browserClient().v1.invoices[":id"]["line-order"].$put({
          param: { id: invoiceId },
          query,
          json: { lineIds: moved(lineIds, index, to) },
        }),
      "The line could not be moved. Try again.",
    );
  }

  function remove() {
    return send(
      () => browserClient().v1.invoices[":id"].lines[":lineId"].$delete({ param, query }),
      "The line could not be deleted. Try again.",
    );
  }

  return (
    <div className="flex flex-col gap-2 text-sm">
      {problem.formError}
      {editing ? (
        <form onSubmit={save} aria-label={`Change ${line.description}`} className="flex flex-wrap items-end gap-2">
          <div className="flex basis-full flex-col gap-1">
            <label className="flex flex-col gap-1 text-stone-600">
              Description
              <input
                name="description"
                defaultValue={line.description}
                {...problem.describedBy("description")}
                className={inputClass}
              />
            </label>
            {problem.fieldError("description")}
          </div>
          {line.kind === "manual" ? (
            <>
              <div className="flex flex-col gap-1">
                <label className="flex flex-col gap-1 text-stone-600">
                  Quantity
                  <input
                    name="quantity"
                    defaultValue={line.quantity}
                    {...problem.describedBy("quantity")}
                    className={`${inputClass} w-24`}
                  />
                </label>
                {problem.fieldError("quantity")}
              </div>
              <div className="flex flex-col gap-1">
                <label className="flex flex-col gap-1 text-stone-600">
                  Unit price ({line.unitPrice.currency})
                  <input
                    name="unitPrice"
                    defaultValue={decimalOfMinorUnits(line.unitPrice.amount, line.unitPrice.currency)}
                    {...problem.describedBy("unitPrice")}
                    className={`${inputClass} w-28`}
                  />
                </label>
                {problem.fieldError("unitPrice")}
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <label className="flex flex-col gap-1 text-stone-600">
                  Hours
                  <input
                    name="duration"
                    defaultValue={formatMinutes(line.minutes)}
                    {...problem.describedBy("duration")}
                    className={`${inputClass} w-24`}
                  />
                </label>
                {problem.fieldError("duration")}
              </div>
              <div className="flex flex-col gap-1">
                <label className="flex flex-col gap-1 text-stone-600">
                  Rate ({line.rate.currency})
                  <input
                    name="rate"
                    defaultValue={decimalOfMinorUnits(line.rate.amount, line.rate.currency)}
                    {...problem.describedBy("rate")}
                    className={`${inputClass} w-28`}
                  />
                </label>
                {problem.fieldError("rate")}
              </div>
            </>
          )}
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-stone-600">
              Tax (%)
              <input
                name="vatRate"
                defaultValue={line.vatRate}
                readOnly={rateIsFixed}
                {...problem.describedBy("vatRate")}
                className={`${inputClass} w-20 read-only:bg-stone-100`}
              />
            </label>
            {problem.fieldError("vatRate")}
          </div>
          <button type="submit" disabled={submitting} className={buttonClass}>
            Save line
          </button>
          <button type="button" disabled={submitting} onClick={() => setEditing(false)} className={buttonClass}>
            Cancel
          </button>
        </form>
      ) : confirmingDelete ? (
        <div className="flex flex-col gap-2">
          <p className="text-stone-600">
            {line.kind === "time"
              ? "Delete this line? Its time entries are no longer on an invoice: they can be changed, deleted and put on a new draft."
              : "Delete this line?"}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={remove}
              className="rounded-md bg-red-700 px-2 py-1 font-medium text-white hover:bg-red-800 disabled:opacity-60"
            >
              Yes, delete line
            </button>
            <button type="button" disabled={submitting} onClick={() => setConfirmingDelete(false)} className={buttonClass}>
              Keep line
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing(true)} className={buttonClass}>
            Edit line
          </button>
          {index > 0 && (
            <button type="button" disabled={submitting} onClick={() => move(index - 1)} className={buttonClass}>
              Move up
            </button>
          )}
          {index < lineIds.length - 1 && (
            <button type="button" disabled={submitting} onClick={() => move(index + 1)} className={buttonClass}>
              Move down
            </button>
          )}
          {lineIds.length > 1 && (
            <button type="button" onClick={() => setConfirmingDelete(true)} className={buttonClass}>
              Delete line
            </button>
          )}
        </div>
      )}
    </div>
  );
}
