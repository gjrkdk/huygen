import { addDays, suggestedDaysBefore, type AgentTime, type TimeSummary, type UnbilledTime } from "@huygen/domain";
import type { z } from "zod";
import { formatDate, formatHours, formatMoney, formatPeriod, formatTimeInUtc } from "./format";
import type { ClientList } from "./routes/clients";
import type { Invoice, InvoiceList } from "./routes/invoices";
import type { ProjectList } from "./routes/projects";
import type { TeamMember } from "./routes/team";
import type { Money } from "./schemas";

type Amount = z.infer<typeof Money>;

export function suggestedPeriod(date: string) {
  return `from ${formatDate(addDays(date, -suggestedDaysBefore))} to ${formatDate(date)}`;
}

export function destinationText({ projectId, taskId }: { projectId: string | null; taskId: string | null }) {
  if (projectId === null) return null;
  return taskId === null ? `project ${projectId}` : `project ${projectId}, task ${taskId}`;
}

export function counted(count: number, noun: string, plural = `${noun}s`) {
  return count === 1 ? `1 ${noun}` : `${count} ${plural}`;
}

export function clientListText({ clients }: z.infer<typeof ClientList>) {
  if (clients.length === 0) return "The workspace has no clients yet.";
  return `The workspace has ${counted(clients.length, "client")}: ${clients.map(({ name }) => name).join(", ")}.`;
}

export function teamListText({ members }: { members: z.infer<typeof TeamMember>[] }) {
  const described = members.map(({ displayName, role }) => `${displayName} (${role})`);
  return `The workspace has ${counted(members.length, "member")}: ${described.join(", ")}.`;
}

export function projectListText({ projects }: z.infer<typeof ProjectList>) {
  if (projects.length === 0) return "The workspace has no projects yet.";
  const described = projects.map(
    ({ name, client, hourlyRate }) => `${name} for ${client.name}${hourlyRate ? ` at ${formatMoney(hourlyRate)} an hour` : ""}`,
  );
  return `The workspace has ${counted(projects.length, "project")}: ${described.join(", ")}.`;
}

function progressText({ progress, paidOn }: { progress: string; paidOn: string | null }) {
  return paidOn === null ? progress : `${progress} on ${formatDate(paidOn)}`;
}

export function invoiceListText({ invoices }: z.infer<typeof InvoiceList>, filter: "open" | "overdue" | undefined) {
  const kind = filter ? `${filter} invoice` : "invoice";
  if (invoices.length === 0) return `There are no ${kind}s.`;
  const lines = invoices.map(
    (invoice) => `${invoice.number ?? "Draft"} for ${invoice.client.name}, ${formatMoney(invoice.total)}, ${progressText(invoice)}`,
  );
  return [`${counted(invoices.length, kind)}:`, ...lines].join("\n");
}

type ShownInvoice = z.infer<typeof Invoice>;

const sendMethods = { email: "Sent by email", peppol: "Delivered over Peppol", manual: "Marked as sent by hand" } as const;

function sendText({ method, occurredAt, recipients }: ShownInvoice["sends"][number]) {
  const to = recipients.length > 0 ? ` to ${recipients.join(", ")}` : "";
  const moment = new Date(occurredAt);
  return `${sendMethods[method]}${to} on ${formatDate(moment)} at ${formatTimeInUtc(moment)}.`;
}

export function invoiceText(invoice: ShownInvoice) {
  const { number, client, period, datesThatApply, lines, taxName, totals, sends } = invoice;
  const vat = { amount: totals.vat.reduce((sum, { amount }) => sum + amount.amount, 0), currency: totals.total.currency };
  return [
    `${number ? `Invoice ${number}` : "Draft invoice"} for ${client.name}, ${formatPeriod(period)}: ${progressText(invoice)}.`,
    `Invoice date ${formatDate(datesThatApply.invoiceDate)}, due ${formatDate(datesThatApply.dueDate)}.`,
    `${counted(lines.length, "line")}, subtotal ${formatMoney(totals.subtotal)}, ${taxName} ${formatMoney(vat)}, total ${formatMoney(totals.total)}.`,
    ...sends.map(sendText),
  ].join("\n");
}

function forAmounts(amounts: Amount[] = []) {
  return amounts.length === 0 ? "" : ` for ${amounts.map(formatMoney).join(" and ")}`;
}

type SummedTime = Pick<TimeSummary, "minutes" | "billableMinutes" | "amounts">;

function summedText({ minutes, billableMinutes, amounts }: SummedTime) {
  return `${formatHours(minutes)}, ${formatHours(billableMinutes)} billable${forAmounts(amounts)}`;
}

function agentTimeLine({ person, project, minutes }: AgentTime) {
  const where = project ? `on ${project.name} (${project.client.name})` : "without a project";
  return `  ${person.name} ${where}: ${formatHours(minutes)}`;
}

function agentTimeLines(agentTime: AgentTime[]) {
  if (agentTime.length === 0) return [];
  return ["Agent time, which is insight and no part of the hours:", ...agentTime.map(agentTimeLine)];
}

export function timeSummaryText({ agentTime, ...summary }: TimeSummary & { agentTime: AgentTime[] }) {
  return [hoursText(summary), ...agentTimeLines(agentTime)].join("\n");
}

function hoursText(summary: TimeSummary) {
  const { minutes, billableMinutes, amounts, period, clients } = summary;
  if (minutes === 0) return `No time from ${formatPeriod(period)}.`;
  return [
    `${formatHours(minutes)} from ${formatPeriod(period)}, of which ${formatHours(billableMinutes)} billable${forAmounts(amounts)}.`,
    ...clients.flatMap(({ client, projects, ...clientTime }) => [
      `${client.name}: ${summedText(clientTime)}`,
      ...projects.map(({ project, ...projectTime }) => `  ${project.name}: ${summedText(projectTime)}`),
    ]),
  ].join("\n");
}

function hoursInvoiced(minutes: number, invoicedMinutes: number) {
  return invoicedMinutes === minutes ? formatHours(minutes) : `${formatHours(minutes)}, invoiced as ${formatHours(invoicedMinutes)}`;
}

function unbilledEntryText({ date, durationMinutes, invoicedMinutes, client, project, task }: UnbilledTime["entries"][number]) {
  const where = [formatDate(date), client.name, project.name, ...(task ? [task.name] : [])].join(", ");
  return `${where}: ${hoursInvoiced(durationMinutes, invoicedMinutes)}`;
}

export function unbilledTimeText({ minutes, invoicedMinutes, amounts, entries }: UnbilledTime) {
  if (entries.length === 0) return "There is no unbilled time.";
  const described = counted(entries.length, "unbilled time entry", "unbilled time entries");
  return [`${described}, ${hoursInvoiced(minutes, invoicedMinutes)}${forAmounts(amounts)}:`, ...entries.map(unbilledEntryText)].join("\n");
}
