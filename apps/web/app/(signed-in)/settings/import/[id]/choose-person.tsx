"use client";

import { useRouter } from "next/navigation";
import { useState, type ChangeEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const fieldNames = ["person"] as const;

const unexpectedFailure = "Your choice could not be saved.";

export function ChoosePerson({
  id,
  people,
  person,
  source,
}: {
  id: string;
  people: { sourceId: string; name: string }[];
  person: string | null;
  source: string;
}) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [saving, setSaving] = useState(false);

  async function choose(event: ChangeEvent<HTMLSelectElement>) {
    setSaving(true);
    problem.clear();
    try {
      const response = await browserClient().v1.imports[":id"].$patch({ param: { id }, json: { person: event.target.value } });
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
      <label htmlFor="person" className="font-medium">
        Which person in {source} are you?
      </label>
      <select
        id="person"
        value={person ?? ""}
        onChange={choose}
        disabled={saving}
        {...problem.describedBy("person")}
        className="rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700"
      >
        {person === null && <option value="">Choose yourself</option>}
        {people.map(({ sourceId, name }) => (
          <option key={sourceId} value={sourceId}>
            {name}
          </option>
        ))}
      </select>
      {problem.fieldError("person")}
      <p className="text-stone-600">Only this person&apos;s time comes over.</p>
    </div>
  );
}
