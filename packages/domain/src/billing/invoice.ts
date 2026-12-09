import type { InvoicedTimeEntry, UninvoicedTimeEntry } from "../tracking/invoiceable-time";
import type { Money } from "../tracking/project";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { InvoiceIsNotADraft, InvoiceLineNotFound, LastInvoiceLine } from "./invoice-errors";

export interface OriginalTimeLine {
  minutes: number;
  rate: Money;
}

export interface InvoiceLine {
  description: string;
  project: { id: string; name: string };
  task: { id: string; name: string } | null;
  minutes: number;
  rate: Money;
  amount: Money;
  vatRate: number;
  original: OriginalTimeLine | null;
  entries: InvoicedTimeEntry[];
}

export type LineChange = Partial<Pick<InvoiceLine, "description" | "minutes" | "rate" | "vatRate">>;

export type IdentifiedLine = InvoiceLine & { id: string };

export interface VatAmount {
  rate: number;
  base: Money;
  amount: Money;
}

export interface Totals {
  subtotal: Money;
  vat: VatAmount[];
  total: Money;
}

export interface Period {
  from: string;
  to: string;
}

export interface DraftInvoice {
  status: "draft";
  number: null;
  client: { id: string; name: string };
  period: Period;
  lines: InvoiceLine[];
  totals: Totals;
}

export type Invoice = Omit<DraftInvoice, "lines"> & { id: string; lines: IdentifiedLine[] };

const basisPointsInWhole = 10_000n;
const minutesInAnHour = 60n;

function roundedHalfUp(numerator: bigint, denominator: bigint) {
  return Number((2n * numerator + denominator) / (2n * denominator));
}

function inLineOrder(a: UninvoicedTimeEntry, b: UninvoicedTimeEntry) {
  return (
    a.project.name.localeCompare(b.project.name) ||
    a.project.id.localeCompare(b.project.id) ||
    (a.task?.name ?? "").localeCompare(b.task?.name ?? "") ||
    (a.task?.id ?? "").localeCompare(b.task?.id ?? "") ||
    a.date.localeCompare(b.date)
  );
}

export function amountOf(minutes: number, rate: Money): Money {
  return { amount: roundedHalfUp(BigInt(minutes) * BigInt(rate.amount), minutesInAnHour), currency: rate.currency };
}

function descriptionOf(project: InvoiceLine["project"], task: InvoiceLine["task"]) {
  return task ? `${project.name}, ${task.name}` : project.name;
}

export function linesOf(entries: UninvoicedTimeEntry[], vatRate: number): InvoiceLine[] {
  const lines = new Map<string, Omit<InvoiceLine, "amount">>();
  for (const { project, task, hourlyRate, ...entry } of entries.toSorted(inLineOrder)) {
    const key = `${project.id}/${task?.id ?? ""}/${hourlyRate.currency}/${hourlyRate.amount}`;
    const line = lines.get(key) ?? {
      description: descriptionOf(project, task),
      project,
      task,
      minutes: 0,
      rate: hourlyRate,
      vatRate,
      original: null,
      entries: [],
    };
    line.minutes += entry.durationMinutes;
    line.entries.push(entry);
    lines.set(key, line);
  }
  return [...lines.values()].map((line) => ({ ...line, amount: amountOf(line.minutes, line.rate) }));
}

export function totalsOf(lines: Pick<InvoiceLine, "amount" | "vatRate">[]): Totals {
  const currency = lines[0]!.amount.currency;
  const bases = new Map<number, number>();
  for (const { amount, vatRate } of lines) bases.set(vatRate, (bases.get(vatRate) ?? 0) + amount.amount);
  const vat = [...bases]
    .toSorted(([a], [b]) => b - a)
    .map(([rate, base]) => ({
      rate,
      base: { amount: base, currency },
      amount: { amount: roundedHalfUp(BigInt(base) * BigInt(rate), basisPointsInWhole), currency },
    }));
  const subtotal = lines.reduce((sum, { amount }) => sum + amount.amount, 0);
  const vatTotal = vat.reduce((sum, { amount }) => sum + amount.amount, 0);
  return {
    subtotal: { amount: subtotal, currency },
    vat,
    total: { amount: subtotal + vatTotal, currency },
  };
}

export function draftInvoice(
  client: DraftInvoice["client"],
  period: Period,
  entries: UninvoicedTimeEntry[],
  vatRate: number,
): DraftInvoice {
  const lines = linesOf(entries, vatRate);
  return { status: "draft", number: null, client, period, lines, totals: totalsOf(lines) };
}

export function identified(draft: DraftInvoice, newId: () => string): Invoice {
  return { ...draft, id: newId(), lines: draft.lines.map((line) => ({ ...line, id: newId() })) };
}

export function editable(invoice: Invoice) {
  if (invoice.status !== "draft") throw new InvoiceIsNotADraft();
  return invoice;
}

export function lineOn(invoice: Invoice, lineId: string) {
  const line = invoice.lines.find((candidate) => candidate.id === lineId);
  if (!line) throw new InvoiceLineNotFound();
  return line;
}

function withLines(invoice: Invoice, lines: IdentifiedLine[]): Invoice {
  return { ...invoice, lines, totals: totalsOf(lines) };
}

const largestAmount = 2_147_483_647;

function changedLine(line: IdentifiedLine, change: LineChange): IdentifiedLine {
  const changed = { ...line, ...change };
  return {
    ...changed,
    amount: amountOf(changed.minutes, changed.rate),
    original: line.original ?? { minutes: line.minutes, rate: line.rate },
  };
}

function isSameLine(line: InvoiceLine, other: InvoiceLine) {
  return (
    line.description === other.description &&
    line.minutes === other.minutes &&
    line.rate.amount === other.rate.amount &&
    line.rate.currency === other.rate.currency &&
    line.vatRate === other.vatRate
  );
}

export function withLineChanged(invoice: Invoice, lineId: string, change: LineChange): Invoice {
  const line = lineOn(editable(invoice), lineId);
  const changed = changedLine(line, change);
  if (isSameLine(line, changed)) return invoice;
  rejectInvalid({
    rate:
      changed.rate.amount > largestAmount || changed.amount.amount > largestAmount
        ? "The rate and hours make the amount of this line too large."
        : undefined,
  });
  return withLines(
    invoice,
    invoice.lines.map((candidate) => (candidate.id === lineId ? changed : candidate)),
  );
}

export function withoutLine(invoice: Invoice, lineId: string): Invoice {
  const line = lineOn(editable(invoice), lineId);
  if (invoice.lines.length === 1) throw new LastInvoiceLine();
  return withLines(
    invoice,
    invoice.lines.filter((candidate) => candidate !== line),
  );
}

export function withLinesInOrder(invoice: Invoice, lineIds: string[]): Invoice {
  const named = new Set(lineIds);
  const namesEveryLineOnce =
    named.size === lineIds.length &&
    named.size === editable(invoice).lines.length &&
    invoice.lines.every((line) => named.has(line.id));
  if (!namesEveryLineOnce) throw new InvalidInput({ lineIds: "Give every line of the draft once, in the new order." });
  if (lineIds.every((lineId, index) => lineId === invoice.lines[index]!.id)) return invoice;
  return withLines(
    invoice,
    lineIds.map((lineId) => lineOn(invoice, lineId)),
  );
}

export function auditValuesOf(invoice: DraftInvoice) {
  return {
    clientId: invoice.client.id,
    period: invoice.period,
    lines: invoice.lines.map(({ description, project, task, minutes, rate, amount, vatRate, entries }) => ({
      description,
      projectId: project.id,
      taskId: task?.id ?? null,
      minutes,
      rate,
      amount,
      vatRate,
      timeEntryIds: entries.map((entry) => entry.id),
    })),
    totals: invoice.totals,
  };
}

export function lineAuditValuesOf({ id, description, minutes, rate, amount, vatRate, original }: IdentifiedLine) {
  return { lineId: id, description, minutes, rate, amount, vatRate, original };
}
