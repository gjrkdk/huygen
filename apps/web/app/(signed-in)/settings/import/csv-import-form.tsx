"use client";

import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const mappedFields = [
  ["date", "Date"],
  ["client", "Client"],
  ["project", "Project"],
  ["task", "Task"],
  ["person", "Person"],
  ["duration", "Duration"],
  ["start", "Start"],
  ["end", "End"],
  ["note", "Note"],
  ["billable", "Billable"],
  ["rate", "Hourly rate"],
  ["amount", "Amount"],
  ["currency", "Currency"],
  ["invoiced", "Invoiced"],
  ["id", "Id"],
] as const;

type Field = (typeof mappedFields)[number][0];

const fieldNames = ["file", "tool", ...mappedFields.map(([field]) => field)] as const;

const unreadableFile = "The file could not be read.";
const unexpectedFailure = "The file could not be imported.";

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700";

interface Recognised {
  tool: string;
  mapping: Partial<Record<Field, string>>;
}

function suggestedColumn(field: Field, label: string, columns: string[], recognised: Recognised | null) {
  if (recognised) return recognised.mapping[field] ?? "";
  return columns.find((column) => [field, label.toLowerCase()].includes(column.trim().toLowerCase())) ?? "";
}

export function CsvImportForm() {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [file, setFile] = useState<string | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [recognised, setRecognised] = useState<Recognised | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    problem.clear();
    setColumns([]);
    setRecognised(null);
    setFile(null);
    const chosen = event.target.files?.[0];
    if (!chosen) return;
    try {
      const text = await chosen.text();
      const response = await browserClient().v1.imports.csv.columns.$post({ json: { file: text } });
      if (response.ok) {
        const read = await response.json();
        setColumns(read.columns);
        setRecognised(read.recognised);
        setFile(text);
      } else await problem.report(response, unreadableFile);
    } catch {
      problem.fail(unreadableFile);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file === null) return;
    const data = new FormData(event.currentTarget);
    const mapping = Object.fromEntries(
      mappedFields.flatMap(([field]) => {
        const column = String(data.get(`column-${field}`) ?? "");
        return column ? [[field, column]] : [];
      }),
    );
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.imports.csv.$post({ json: { file, tool: String(data.get("tool")), mapping } });
      if (response.ok) {
        router.push(`/settings/import/${(await response.json()).id}`);
        return;
      }
      await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    }
    setSubmitting(false);
  }

  return (
    <form onSubmit={submit} noValidate aria-labelledby="csv-import" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="csv-import" className="text-lg font-semibold tracking-tight">
          CSV file
        </h2>
        <p className="text-sm text-stone-600">
          Upload the CSV export of any tool and say which column holds what. Huygen reads durations such as 1.5, 1,5, 1:30 and
          01:30:00, and asks you when a date such as 03/04 can be read two ways.
        </p>
      </div>
      {problem.formError}
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="csv-file" className="font-medium">
          Export
        </label>
        <input id="csv-file" type="file" accept=".csv,.tsv,.txt,text/csv" onChange={choose} {...problem.describedBy("file")} />
        {problem.fieldError("file")}
      </div>
      {file !== null && (
        <>
          <div className="flex flex-col gap-1 text-sm">
            <label htmlFor="tool" className="font-medium">
              Exported from
            </label>
            <input id="tool" name="tool" placeholder="Toggl" autoComplete="off" defaultValue={recognised?.tool ?? ""} {...problem.describedBy("tool")} className={inputClass} />
            <p className="text-stone-500">Imported time shows this name, and time invoiced there reads as invoiced in it.</p>
            {problem.fieldError("tool")}
          </div>
          <fieldset className="flex flex-col gap-3 text-sm">
            <legend className="font-medium">Columns</legend>
            {recognised && (
              <p role="status" className="text-stone-600">
                This is an export of {recognised.tool}. The columns are filled in; change any you want.
              </p>
            )}
            <p className="text-stone-600">
              Date, project and the duration are needed; a start and an end can stand in for the duration. Without a rate or an
              amount, the preview asks for an hourly rate per project.
            </p>
            {mappedFields.map(([field, label]) => (
              <div key={field} className="flex flex-col gap-1">
                <label htmlFor={`column-${field}`}>{label}</label>
                <select
                  id={`column-${field}`}
                  name={`column-${field}`}
                  defaultValue={suggestedColumn(field, label, columns, recognised)}
                  {...problem.describedBy(field)}
                  className={inputClass}
                >
                  <option value="">Not in the file</option>
                  {columns.map((column, index) => (
                    <option key={index} value={column}>
                      {column}
                    </option>
                  ))}
                </select>
                {problem.fieldError(field)}
              </div>
            ))}
          </fieldset>
          <button
            type="submit"
            disabled={submitting}
            className="self-start rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            Read the file
          </button>
        </>
      )}
    </form>
  );
}
