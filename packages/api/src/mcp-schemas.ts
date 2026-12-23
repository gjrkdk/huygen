import { z } from "@hono/zod-openapi";
import { AgentTime } from "./routes/agent-time";
import { Money } from "./schemas";

export const invoiceId = z.string().describe("The id of the invoice, as list_invoices gives it");

export function userToday(what: string) {
  return z
    .string()
    .optional()
    .describe(`The user's local date as YYYY-MM-DD, ${what}. When left out, today's date in UTC is used.`);
}

export const overdueToday = userToday("on which an invoice is overdue from the day after its due date");

export const projectId = z.string().describe("The project, as list_projects gives it");

export const taskId = z.string().optional().describe("A task available on the project, as list_projects gives it; leave it out for no task");

export const suggestionDay = {
  date: z.string().describe("The day asked as YYYY-MM-DD; the suggestions cover it and the 7 days before it"),
  timeZone: z.string().describe("The user's time zone, an IANA name such as Europe/Amsterdam"),
};

export const listedDay = {
  date: suggestionDay.date.describe("The date the suggestion was listed with, as YYYY-MM-DD"),
  timeZone: suggestionDay.timeZone,
};

const Named = z.object({ id: z.uuid(), name: z.string() });

const totals = {
  minutes: z.int().describe("Every minute, billable or not; a running timer counts with the minutes it had before its current run"),
  billableMinutes: z.int().describe("The minutes without a task or on a billable task"),
  amounts: z
    .array(Money)
    .optional()
    .describe("The real billable minutes at the rates of their time entries, without the invoice rounding: per rate the minutes are added up and then rounded to the smallest unit, one amount per currency, never added across currencies. Left out for a member, who sees no amounts"),
};

export const TimeSummary = z.object({
  period: z.object({ from: z.string(), to: z.string() }),
  ...totals,
  clients: z
    .array(z.object({ client: Named, ...totals, projects: z.array(z.object({ project: Named, ...totals })).describe("By name") }))
    .describe("The clients with time in the period, by name"),
  agentTime: z
    .array(AgentTime)
    .describe("How long coding agents worked in the period, by project and then by person, the line without a project last. Insight only: no part of the hours and amounts above"),
});

export const UnbilledTime = z.object({
  minutes: z.int().describe("The real minutes of the entries"),
  invoicedMinutes: z.int().describe("The minutes the entries would be invoiced with, after the workspace's invoice rounding"),
  amounts: z
    .array(Money)
    .describe(
      "What draft invoices would bill for these entries before tax, one amount per currency, never added across currencies: per line of project, task and rate, the invoiced minutes at the rate",
    ),
  entries: z.array(
    z.object({
      id: z.uuid(),
      date: z.string(),
      durationMinutes: z.int().describe("The real minutes of the entry"),
      invoicedMinutes: z.int().describe("The minutes a draft invoice would bill, after the workspace's invoice rounding"),
      note: z.string().nullable(),
      client: Named,
      project: Named,
      task: Named.nullable(),
      hourlyRate: Money,
      person: z.string().describe('The name of the person who did the work, or their email address while they have no name, followed by " (removed)" once they left the workspace or were removed'),
    }),
  ),
});
