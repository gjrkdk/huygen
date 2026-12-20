"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { planLimitTextsFor, type FreePlanLimit, type PlanLimitRefusal, type ReadOnlyRefusal } from "./plan-limit-texts";

export interface FormProblem<Field extends string> {
  message?: string | undefined;
  planLimit?: PlanLimitRefusal | undefined;
  readOnly?: ReadOnlyRefusal | undefined;
  fields: Partial<Record<Field, string>>;
}

const freePlanLimits: readonly FreePlanLimit[] = ["members", "clients", "peppol"];

function isFreePlanLimit(value: unknown): value is FreePlanLimit {
  return freePlanLimits.some((limit) => limit === value);
}

function planLimitOf(status: number, { limit, canUpgrade }: { limit?: unknown; canUpgrade?: unknown }): PlanLimitRefusal | undefined {
  if (status !== 402 || !isFreePlanLimit(limit)) return undefined;
  return { limit, canUpgrade: canUpgrade === true };
}

function readOnlyOf(status: number, { readOnly, excesses, canUpgrade }: { readOnly?: unknown; excesses?: unknown; canUpgrade?: unknown }): ReadOnlyRefusal | undefined {
  if (status !== 402 || readOnly !== true || !Array.isArray(excesses)) return undefined;
  return { excesses: excesses as ReadOnlyRefusal["excesses"], canUpgrade: canUpgrade === true };
}

function PlanAlert({ text }: { text: string }) {
  const texts = planLimitTextsFor(navigator.languages);
  return (
    <p role="alert" className="text-sm text-red-700">
      {text}{" "}
      <Link href="/settings/plan" className="font-medium underline">
        {texts.planLink}
      </Link>
    </p>
  );
}

function PlanLimitAlert({ refusal }: { refusal: PlanLimitRefusal }) {
  return <PlanAlert text={planLimitTextsFor(navigator.languages).refusal(refusal)} />;
}

function ReadOnlyAlert({ refusal }: { refusal: ReadOnlyRefusal }) {
  const texts = planLimitTextsFor(navigator.languages);
  return <PlanAlert text={`${texts.readOnly(refusal)} ${texts.readOnlyRemedy(refusal)}`} />;
}

const noProblem = { fields: {} };

async function problemFrom<Field extends string>(
  response: Response,
  fallback: string,
  fieldNames: readonly Field[],
): Promise<FormProblem<Field>> {
  const body = (await response.json().catch(() => ({}))) as {
    error?: unknown;
    fields?: unknown;
    limit?: unknown;
    canUpgrade?: unknown;
    readOnly?: unknown;
    excesses?: unknown;
  };
  const planLimit = planLimitOf(response.status, body);
  if (planLimit) return { planLimit, fields: {} };
  const readOnly = readOnlyOf(response.status, body);
  if (readOnly) return { readOnly, fields: {} };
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
    formError: problem.planLimit ? (
      <PlanLimitAlert refusal={problem.planLimit} />
    ) : problem.readOnly ? (
      <ReadOnlyAlert refusal={problem.readOnly} />
    ) : (
      problem.message && (
      <p role="alert" className="text-sm text-red-700">
        {problem.message}
      </p>
      )
    ),
  };
}
