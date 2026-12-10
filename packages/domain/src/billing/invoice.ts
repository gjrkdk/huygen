import type { InvoicedTimeEntry, UninvoicedTimeEntry } from "../tracking/invoiceable-time";
import { roundedMinutes, type InvoiceRounding } from "./rounding";
import type { Money } from "../tracking/project";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { InvoiceFinalised, InvoiceLineNotFound, LastInvoiceLine } from "./invoice-errors";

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

export function creditNoteOf(invoice: Identified<FinalisedInvoice>, number: string, invoiceDate: string): CreditNote {
  const lines = invoice.lines.map((line) => ({
    ...line,
    minutes: negated(line.minutes),
    amount: { ...line.amount, amount: negated(line.amount.amount) },
    original: null,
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
): Omit<Draft, keyof FixedDates | "status" | "number"> & Pick<FinalisedInvoice, keyof FixedDates | "status" | "number"> {
  return { ...draft, status: "finalised", number, invoiceDate: dates.invoiceDate, dueDate: dates.dueDate };
}

export type Identified<Content extends InvoiceContent> = Omit<Content, "lines"> & { id: string; lines: IdentifiedLine[] };

export type Invoice =
  | Identified<DraftInvoice>
  | Identified<FinalisedInvoice>
  | Identified<CreditedInvoice>
  | Identified<CreditNote>;

export type IdentifiedDraft = Identified<DraftInvoice>;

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

export function amountOf(minutes: number, rate: Money): Money {
  return { amount: roundedHalfUp(BigInt(minutes) * BigInt(rate.amount), minutesInAnHour), currency: rate.currency };
}

function descriptionOf(project: InvoiceLine["project"], task: InvoiceLine["task"]) {
  return task ? `${project.name}, ${task.name}` : project.name;
}

export function linesOf(entries: UninvoicedTimeEntry[], vatRate: number, rounding: InvoiceRounding): InvoiceLine[] {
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
    const invoicedMinutes = roundedMinutes(entry.durationMinutes, rounding);
    line.minutes += invoicedMinutes;
    line.entries.push({ ...entry, invoicedMinutes });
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

export function identified<Content extends InvoiceContent>(content: Content, newId: () => string): Identified<Content> {
  return { ...content, id: newId(), lines: content.lines.map((line) => ({ ...line, id: newId() })) };
}

export function editable(invoice: Invoice): IdentifiedDraft {
  if (invoice.status !== "draft") throw new InvoiceFinalised();
  return invoice;
}

export function lineOn(invoice: Invoice, lineId: string) {
  const line = invoice.lines.find((candidate) => candidate.id === lineId);
  if (!line) throw new InvoiceLineNotFound();
  return line;
}

function withLines(invoice: IdentifiedDraft, lines: IdentifiedLine[]): IdentifiedDraft {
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

export function withLineChanged(invoice: Invoice, lineId: string, change: LineChange): IdentifiedDraft {
  const draft = editable(invoice);
  const line = lineOn(draft, lineId);
  const changed = changedLine(line, change);
  if (isSameLine(line, changed)) return draft;
  rejectInvalid({
    rate:
      changed.rate.amount > largestAmount || changed.amount.amount > largestAmount
        ? "The rate and hours make the amount of this line too large."
        : undefined,
  });
  return withLines(
    draft,
    draft.lines.map((candidate) => (candidate.id === lineId ? changed : candidate)),
  );
}

export function withoutLine(invoice: Invoice, lineId: string): IdentifiedDraft {
  const draft = editable(invoice);
  const line = lineOn(draft, lineId);
  if (draft.lines.length === 1) throw new LastInvoiceLine();
  return withLines(
    draft,
    draft.lines.filter((candidate) => candidate !== line),
  );
}

export function withLinesInOrder(invoice: Invoice, lineIds: string[]): IdentifiedDraft {
  const draft = editable(invoice);
  const named = new Set(lineIds);
  const namesEveryLineOnce =
    named.size === lineIds.length && named.size === draft.lines.length && draft.lines.every((line) => named.has(line.id));
  if (!namesEveryLineOnce) throw new InvalidInput({ lineIds: "Give every line of the draft once, in the new order." });
  if (lineIds.every((lineId, index) => lineId === draft.lines[index]!.id)) return draft;
  return withLines(
    draft,
    lineIds.map((lineId) => lineOn(draft, lineId)),
  );
}

export function auditValuesOf(invoice: InvoiceContent) {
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
