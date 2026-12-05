"use client";

import { useId, useState } from "react";

export interface FormProblem<Field extends string> {
  message?: string | undefined;
  fields: Partial<Record<Field, string>>;
}

const noProblem = { fields: {} };

async function problemFrom<Field extends string>(
  response: Response,
  fallback: string,
  fieldNames: readonly Field[],
): Promise<FormProblem<Field>> {
  const body = (await response.json().catch(() => ({}))) as { error?: unknown; fields?: unknown };
  const reported = typeof body.fields === "object" && body.fields !== null ? Object.entries(body.fields) : [];
  const fields: Partial<Record<Field, string>> = {};
  const unshownMessages: string[] = [];
  for (const [name, message] of reported) {
    if (typeof message !== "string") continue;
    if (fieldNames.includes(name as Field)) fields[name as Field] = message;
    else unshownMessages.push(message);
  }
  if (unshownMessages.length > 0) return { message: unshownMessages.join(" "), fields };
  if (Object.keys(fields).length > 0) return { fields };
  return { message: typeof body.error === "string" ? body.error : fallback, fields };
}

export function useFormProblem<Field extends string>(fieldNames: readonly Field[]) {
  const idPrefix = useId();
  const [problem, setProblem] = useState<FormProblem<Field>>(noProblem);
  const errorId = (field: Field) => `${idPrefix}-${field}-error`;

  return {
    clear: () => setProblem(noProblem),
    fail: (message: string) => setProblem({ message, fields: {} }),
    failField: (field: Field, message: string) => setProblem({ fields: { [field]: message } as Partial<Record<Field, string>> }),
    report: async (response: Response, fallback: string) => setProblem(await problemFrom(response, fallback, fieldNames)),
    describedBy: (field: Field) =>
      problem.fields[field] ? { "aria-invalid": true, "aria-describedby": errorId(field) } : {},
    fieldError: (field: Field) =>
      problem.fields[field] && (
        <p id={errorId(field)} role="alert" className="text-sm text-red-700">
          {problem.fields[field]}
        </p>
      ),
    formError: problem.message && (
      <p role="alert" className="text-sm text-red-700">
        {problem.message}
      </p>
    ),
  };
}
