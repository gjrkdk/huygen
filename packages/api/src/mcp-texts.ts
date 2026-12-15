import type { TimeSummary, UnbilledTime } from "@huygen/domain";
import { formatDate, formatHours, formatMoney, formatPeriod } from "./format";

type Money = { amount: number; currency: string };

function counted(count: number, noun: string, plural = `${noun}s`) {
  return count === 1 ? `1 ${noun}` : `${count} ${plural}`;
}

export function clientListText({ clients }: { clients: { name: string }[] }) {
  if (clients.length === 0) return "The workspace has no clients yet.";
  return `The workspace has ${counted(clients.length, "client")}: ${clients.map(({ name }) => name).join(", ")}.`;
}

export function projectListText({ projects }: { projects: { name: string; client: { name: string }; hourlyRate: Money }[] }) {
  if (projects.length === 0) return "The workspace has no projects yet.";
  const described = projects.map(({ name, client, hourlyRate }) => `${name} for ${client.name} at ${formatMoney(hourlyRate)} an hour`);
  return `The workspace has ${counted(projects.length, "project")}: ${described.join(", ")}.`;
}

function progressText({ progress, paidOn }: { progress: string; paidOn: string | null }) {
  return paidOn === null ? progress : `${progress} on ${formatDate(paidOn)}`;
}

interface ListedInvoice {
  number: string | null;
  client: { name: string };
  total: Money;
  progress: string;
  paidOn: string | null;
}

export function invoiceListText({ invoices }: { invoices: ListedInvoice[] }, filter: "open" | "overdue" | undefined) {
  const kind = filter ? `${filter} invoice` : "invoice";
  if (invoices.length === 0) return `There are no ${kind}s.`;
  const lines = invoices.map(
    (invoice) => `${invoice.number ?? "Draft"} for ${invoice.client.name}, ${formatMoney(invoice.total)}, ${progressText(invoice)}`,
  );
  return [`${counted(invoices.length, kind)}:`, ...lines].join("\n");
}

const sendMethods = { email: "Emailed", peppol: "Delivered over Peppol", manual: "Marked as sent" } as const;

interface ShownInvoice extends Omit<ListedInvoice, "total"> {
  period: { from: string; to: string };
  datesThatApply: { invoiceDate: string; dueDate: string };
  lines: unknown[];
  taxName: string;
  totals: { subtotal: Money; vat: { amount: Money }[]; total: Money };
  sends: { method: keyof typeof sendMethods; occurredAt: string; recipients: string[] }[];
}

function sendText({ method, occurredAt, recipients }: ShownInvoice["sends"][number]) {
  const to = recipients.length > 0 ? ` to ${recipients.join(", ")}` : "";
  return `${sendMethods[method]}${to} on ${formatDate(new Date(occurredAt))}.`;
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

function forAmounts(amounts: Money[]) {
  return amounts.length === 0 ? "" : ` for ${amounts.map(formatMoney).join(" and ")}`;
}

type SummedTime = Pick<TimeSummary, "minutes" | "billableMinutes" | "amounts">;

function summedText({ minutes, billableMinutes, amounts }: SummedTime) {
  return `${formatHours(minutes)}, ${formatHours(billableMinutes)} billable${forAmounts(amounts)}`;
}

export function timeSummaryText(summary: TimeSummary) {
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

function unbilledEntryText({ date, durationMinutes, client, project, task, amount }: UnbilledTime["entries"][number]) {
  const where = [formatDate(date), client.name, project.name, ...(task ? [task.name] : [])].join(", ");
  return `${where}: ${formatHours(durationMinutes)}, ${formatMoney(amount)}`;
}

export function unbilledTimeText({ minutes, amounts, entries }: UnbilledTime) {
  if (entries.length === 0) return "There is no unbilled time.";
  const described = counted(entries.length, "unbilled time entry", "unbilled time entries");
  return [`${described}, ${formatHours(minutes)}${forAmounts(amounts)}:`, ...entries.map(unbilledEntryText)].join("\n");
}
