import { z } from "@hono/zod-openapi";
import { Money } from "./schemas";

const Named = z.object({ id: z.uuid(), name: z.string() });

const totals = {
  minutes: z.int().describe("Every minute, billable or not; a running timer counts with the minutes it had before its current run"),
  billableMinutes: z.int().describe("The minutes without a task or on a billable task"),
  amounts: z.array(Money).describe("The billable minutes at the rates of their time entries, one amount per currency, never added across currencies"),
};

export const TimeSummary = z.object({
  period: z.object({ from: z.string(), to: z.string() }),
  ...totals,
  clients: z
    .array(z.object({ client: Named, ...totals, projects: z.array(z.object({ project: Named, ...totals })).describe("By name") }))
    .describe("The clients with time in the period, by name"),
});

export const UnbilledTime = z.object({
  minutes: z.int(),
  amounts: z
    .array(Money)
    .describe(
      "One amount per currency, never added across currencies. The minutes at one rate are added up before they are rounded, as on an invoice line, so this can differ by a smallest unit from the sum of the amounts of the entries",
    ),
  entries: z.array(
    z.object({
      id: z.uuid(),
      date: z.string(),
      durationMinutes: z.int(),
      note: z.string().nullable(),
      client: Named,
      project: Named,
      task: Named.nullable(),
      hourlyRate: Money,
      amount: Money.describe("The duration at the hourly rate, rounded half away from zero to the currency's smallest unit"),
    }),
  ),
});
