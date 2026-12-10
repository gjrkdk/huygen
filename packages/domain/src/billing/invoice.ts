import type { InvoicedTimeEntry, UninvoicedTimeEntry } from "../tracking/invoiceable-time";
import { roundedMinutes, type InvoiceRounding } from "./rounding";
import type { Money } from "../tracking/project";

export interface InvoiceLine {
  project: { id: string; name: string };
  task: { id: string; name: string } | null;
  minutes: number;
  rate: Money;
  amount: Money;
  vatRate: number;
  entries: InvoicedTimeEntry[];
}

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

interface InvoiceContent {
  client: { id: string; name: string };
  period: Period;
  includesTimeSpecification: boolean;
  lines: InvoiceLine[];
  totals: Totals;
}

export interface CreditNoteReference {
  id: string;
  number: string;
}

export interface CreditedInvoiceReference {
  id: string;
  number: string;
  invoiceDate: string;
}

interface NoCredit {
  creditNote: null;
  creditedInvoice: null;
}

export interface DraftInvoice extends InvoiceContent, NoCredit {
  status: "draft";
  number: null;
  invoiceDate: string | null;
  dueDate: string | null;
}

export interface FixedDates {
  invoiceDate: string;
  dueDate: string;
}

export interface FinalisedInvoice extends InvoiceContent, FixedDates, NoCredit {
  status: "finalised";
  number: string;
}

export interface CreditedInvoice extends InvoiceContent, FixedDates {
  status: "credited";
  number: string;
  creditNote: CreditNoteReference;
  creditedInvoice: null;
}

export interface CreditNote extends InvoiceContent, FixedDates {
  status: "credit_note";
  number: string;
  creditNote: null;
  creditedInvoice: CreditedInvoiceReference;
}

function negated(value: number) {
  return 0 - value;
}

export function creditNoteOf(invoice: FinalisedInvoice & { id: string }, number: string, invoiceDate: string): CreditNote {
  const lines = invoice.lines.map((line) => ({
    ...line,
    minutes: negated(line.minutes),
    amount: { ...line.amount, amount: negated(line.amount.amount) },
    entries: [],
  }));
  return {
    status: "credit_note",
    number,
    client: invoice.client,
    period: invoice.period,
    invoiceDate,
    dueDate: invoiceDate,
    includesTimeSpecification: false,
    lines,
    totals: totalsOf(lines),
    creditNote: null,
    creditedInvoice: { id: invoice.id, number: invoice.number, invoiceDate: invoice.invoiceDate },
  };
}

export function finalised<Draft extends DraftInvoice>(
  draft: Draft,
  number: string,
  dates: FixedDates,
): Omit<Draft, keyof FinalisedInvoice> & FinalisedInvoice {
  return { ...draft, status: "finalised", number, invoiceDate: dates.invoiceDate, dueDate: dates.dueDate };
}

const basisPointsInWhole = 10_000n;
const minutesInAnHour = 60n;

function roundedHalfUp(numerator: bigint, denominator: bigint): number {
  if (numerator < 0n) return -roundedHalfUp(-numerator, denominator);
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

export function linesOf(entries: UninvoicedTimeEntry[], vatRate: number, rounding: InvoiceRounding): InvoiceLine[] {
  const lines = new Map<string, Omit<InvoiceLine, "amount">>();
  for (const { project, task, hourlyRate, ...entry } of entries.toSorted(inLineOrder)) {
    const key = `${project.id}/${task?.id ?? ""}/${hourlyRate.currency}/${hourlyRate.amount}`;
    const line = lines.get(key) ?? { project, task, minutes: 0, rate: hourlyRate, vatRate, entries: [] };
    const invoicedMinutes = roundedMinutes(entry.durationMinutes, rounding);
    line.minutes += invoicedMinutes;
    line.entries.push({ ...entry, invoicedMinutes });
    lines.set(key, line);
  }
  return [...lines.values()].map((line) => ({
    ...line,
    amount: {
      amount: roundedHalfUp(BigInt(line.minutes) * BigInt(line.rate.amount), minutesInAnHour),
      currency: line.rate.currency,
    },
  }));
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
  rounding: InvoiceRounding,
): DraftInvoice {
  const lines = linesOf(entries, vatRate, rounding);
  return {
    status: "draft",
    number: null,
    client,
    period,
    invoiceDate: null,
    dueDate: null,
    includesTimeSpecification: true,
    lines,
    totals: totalsOf(lines),
    creditNote: null,
    creditedInvoice: null,
  };
}

export function auditValuesOf(invoice: InvoiceContent) {
  return {
    clientId: invoice.client.id,
    period: invoice.period,
    lines: invoice.lines.map(({ project, task, minutes, rate, amount, vatRate, entries }) => ({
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
