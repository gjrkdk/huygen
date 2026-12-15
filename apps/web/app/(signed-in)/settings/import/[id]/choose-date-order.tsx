"use client";

import { useRouter } from "next/navigation";
import { useState, type ChangeEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

type DateOrder = "year_month_day" | "day_month_year" | "month_day_year";

const orderLabels: Record<DateOrder, string> = {
  year_month_day: "Year, month, day (2026-03-04 is 4 March)",
  day_month_year: "Day, month, year (03/04/2026 is 3 April)",
  month_day_year: "Month, day, year (03/04/2026 is 4 March)",
};

const fieldNames = ["dateOrder"] as const;

const unexpectedFailure = "Your choice could not be saved.";

export function ChooseDateOrder({ id, choices, chosen }: { id: string; choices: DateOrder[]; chosen: DateOrder | null }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [saving, setSaving] = useState(false);

  async function choose(event: ChangeEvent<HTMLSelectElement>) {
    setSaving(true);
    problem.clear();
    try {
      const response = await browserClient().v1.imports[":id"].$patch({ param: { id }, json: { dateOrder: event.target.value as DateOrder } });
      if (response.ok) router.refresh();
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-1 text-sm">
      {problem.formError}
      <label htmlFor="dateOrder" className="font-medium">
        How does the file write its dates?
      </label>
      <select
        id="dateOrder"
        value={chosen ?? ""}
        onChange={choose}
        disabled={saving}
        {...problem.describedBy("dateOrder")}
        className="rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700"
      >
        {chosen === null && <option value="">Choose an order</option>}
        {choices.map((order) => (
          <option key={order} value={order}>
            {orderLabels[order]}
          </option>
        ))}
      </select>
      {problem.fieldError("dateOrder")}
      <p className="text-stone-600">Its dates can be read either way. The time comes over once you choose.</p>
    </div>
  );
}
