import type { InvoiceableTimeEntry, InvoicedTimeEntry, RoundedTimeEntry, UninvoicedTimeEntry } from "../tracking/invoiceable-time";
import { roundedMinutes, type InvoiceRounding } from "./rounding";
import type { Money } from "../tracking/project";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { InvoiceFinalised, InvoiceLineNotFound, LastInvoiceLine, TimeEntryNotOnInvoice } from "./invoice-errors";
import { largestAmount, roundedHalfAwayFromZero, sameNumberIn, type Currency } from "../currency";
import type { Language } from "./language";
import { negatedNationalVat, type NationalVat } from "./national-vat";
import { fixedRateProblemOf, taxCategoryOf, type TaxCategory, type TaxTreatment } from "./tax";

export interface OriginalTimeLine {
  minutes: number;
  rate: Money;
}

interface LineBase {
  description: string;
  amount: Money;
  vatRate: number;
  taxCategory: TaxCategory;
}

export interface TimeLine extends LineBase {
  kind: "time";
  project: { id: string; name: string };
  task: { id: string; name: string } | null;
  minutes: number;
  rate: Money;
  original: OriginalTimeLine | null;
  entries: InvoicedTimeEntry[];
}

export interface ManualLine extends LineBase {
  kind: "manual";
  quantity: number;
  unitPrice: Money;
}

export type InvoiceLine = TimeLine | ManualLine;

export interface LineChange {
  description?: string;
  minutes?: number;
  rate?: Money;
  quantity?: number;
  unitPrice?: Money;
  vatRate?: number;
}

export type NewManualLine = Omit<ManualLine, "kind" | "amount" | "taxCategory">;

export type IdentifiedLine = InvoiceLine & { id: string };

type IdentifiedTimeLine = TimeLine & { id: string };

export function entriesOf(line: InvoiceLine) {
  return line.kind === "time" ? line.entries : [];
}

export interface VatAmount {
  category: TaxCategory;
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
  includesPeople: boolean;
  taxTreatment: TaxTreatment;
  language: Language;
  currency: Currency;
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

export interface FixedTax {
  taxName: string;
  nationalVat: NationalVat | null;
}

export interface FinalisedInvoice extends InvoiceContent, FixedDates, FixedTax, NoCredit {
  status: "finalised";
  number: string;
}

export interface CreditedInvoice extends InvoiceContent, FixedDates, FixedTax {
  status: "credited";
  number: string;
  creditNote: CreditNoteReference;
  creditedInvoice: null;
}

export interface CreditNote extends InvoiceContent, FixedDates, FixedTax {
  status: "credit_note";
  number: string;
  creditNote: null;
  creditedInvoice: CreditedInvoiceReference;
}

function negated(value: number) {
  return 0 - value;
}

export function creditNoteOf(invoice: Identified<FinalisedInvoice>, number: string, invoiceDate: string): CreditNote {
  const lines = invoice.lines.map((line): IdentifiedLine => {
    const amount = { ...line.amount, amount: negated(line.amount.amount) };
    if (line.kind === "manual") return { ...line, quantity: negated(line.quantity), amount };
    return { ...line, minutes: negated(line.minutes), amount, original: null, entries: [] };
  });
  return {
    status: "credit_note",
    number,
    taxName: invoice.taxName,
    nationalVat: negatedNationalVat(invoice.nationalVat),
    client: invoice.client,
    period: invoice.period,
    invoiceDate,
    dueDate: invoiceDate,
    includesTimeSpecification: false,
    includesPeople: false,
    taxTreatment: invoice.taxTreatment,
    language: invoice.language,
    currency: invoice.currency,
    lines,
    totals: totalsOf(lines, invoice.currency),
    creditNote: null,
    creditedInvoice: { id: invoice.id, number: invoice.number, invoiceDate: invoice.invoiceDate },
  };
}

export function finalised<Draft extends DraftInvoice>(
  draft: Draft,
  number: string,
  fixed: FixedDates & FixedTax,
): Omit<Draft, keyof FixedDates | keyof FixedTax | "status" | "number"> &
  Pick<FinalisedInvoice, keyof FixedDates | keyof FixedTax | "status" | "number"> {
  const { invoiceDate, dueDate, taxName, nationalVat } = fixed;
  return { ...draft, status: "finalised", number, invoiceDate, dueDate, taxName, nationalVat };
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
const thousandthsInAUnit = 1_000n;

function inLineOrder(a: InvoiceableTimeEntry, b: InvoiceableTimeEntry) {
  return (
    a.project.name.localeCompare(b.project.name) ||
    a.project.id.localeCompare(b.project.id) ||
    (a.task?.name ?? "").localeCompare(b.task?.name ?? "") ||
    (a.task?.id ?? "").localeCompare(b.task?.id ?? "") ||
    a.date.localeCompare(b.date)
  );
}

export function amountOf(minutes: number, rate: Money): Money {
  return { amount: roundedHalfAwayFromZero(BigInt(minutes) * BigInt(rate.amount), minutesInAnHour), currency: rate.currency };
}

export function manualAmountOf(quantity: number, unitPrice: Money): Money {
  return {
    amount: roundedHalfAwayFromZero(BigInt(quantity) * BigInt(unitPrice.amount), thousandthsInAUnit),
    currency: unitPrice.currency,
  };
}

function descriptionOf(project: TimeLine["project"], task: TimeLine["task"]) {
  return task ? `${project.name}, ${task.name}` : project.name;
}

export type InvoicedTime = Pick<TimeLine, "project" | "task" | "minutes" | "rate" | "amount"> & { entries: RoundedTimeEntry[] };

export function invoicedTimeOf(entries: InvoiceableTimeEntry[], rounding: InvoiceRounding): InvoicedTime[] {
  const lines = new Map<string, Omit<InvoicedTime, "amount">>();
  for (const { project, task, hourlyRate, ...entry } of entries.toSorted(inLineOrder)) {
    const key = `${project.id}/${task?.id ?? ""}/${hourlyRate.currency}/${hourlyRate.amount}`;
    const line = lines.get(key) ?? { project, task, minutes: 0, rate: hourlyRate, entries: [] };
    const invoicedMinutes = roundedMinutes(entry.durationMinutes, rounding);
    line.minutes += invoicedMinutes;
    line.entries.push({ id: entry.id, date: entry.date, durationMinutes: entry.durationMinutes, note: entry.note, invoicedMinutes });
    lines.set(key, line);
  }
  return [...lines.values()].map((line) => ({ ...line, amount: amountOf(line.minutes, line.rate) }));
}

export function linesOf(
  entries: UninvoicedTimeEntry[],
  vatRate: number,
  rounding: InvoiceRounding,
  treatment: TaxTreatment,
): TimeLine[] {
  const people = new Map(entries.map(({ id, person }) => [id, person]));
  return invoicedTimeOf(entries, rounding).map((time) => ({
    kind: "time",
    description: descriptionOf(time.project, time.task),
    ...time,
    entries: time.entries.map((entry): InvoicedTimeEntry => ({ ...entry, person: people.get(entry.id)! })),
    vatRate,
    taxCategory: taxCategoryOf(treatment, vatRate),
    original: null,
  }));
}

function byRateThenCategory(a: Omit<VatAmount, "amount">, b: Omit<VatAmount, "amount">) {
  return b.rate - a.rate || a.category.localeCompare(b.category);
}

export function totalsOf(lines: Pick<InvoiceLine, "amount" | "vatRate" | "taxCategory">[], currency: Currency): Totals {
  const bases = new Map<string, Omit<VatAmount, "amount">>();
  for (const { amount, vatRate: rate, taxCategory: category } of lines) {
    const key = `${category}/${rate}`;
    const base = bases.get(key)?.base.amount ?? 0;
    bases.set(key, { category, rate, base: { amount: base + amount.amount, currency } });
  }
  const vat = [...bases.values()].toSorted(byRateThenCategory).map((group) => ({
    ...group,
    amount: { amount: roundedHalfAwayFromZero(BigInt(group.base.amount) * BigInt(group.rate), basisPointsInWhole), currency },
  }));
  const subtotal = lines.reduce((sum, { amount }) => sum + amount.amount, 0);
  const vatTotal = vat.reduce((sum, { amount }) => sum + amount.amount, 0);
  return {
    subtotal: { amount: subtotal, currency },
    vat,
    total: { amount: subtotal + vatTotal, currency },
  };
}

export function vatRateUnder(treatment: TaxTreatment, standardRate: number) {
  return treatment.kind === "standard" ? standardRate : 0;
}

export function draftInvoice(
  client: DraftInvoice["client"],
  period: Period,
  entries: UninvoicedTimeEntry[],
  vatRate: number,
  rounding: InvoiceRounding,
  taxTreatment: TaxTreatment,
  language: Language,
  currency: Currency,
): DraftInvoice {
  const lines = linesOf(entries, vatRateUnder(taxTreatment, vatRate), rounding, taxTreatment);
  return {
    status: "draft",
    number: null,
    client,
    period,
    invoiceDate: null,
    dueDate: null,
    includesTimeSpecification: true,
    includesPeople: false,
    taxTreatment,
    language,
    currency,
    lines,
    totals: totalsOf(lines, currency),
    creditNote: null,
    creditedInvoice: null,
  };
}

export function identified<Content extends InvoiceContent>(content: Content, newId: () => string): Identified<Content> {
  return { ...content, id: newId(), lines: content.lines.map((line) => ({ ...line, id: newId() })) };
}

function isSameTreatment(treatment: TaxTreatment, other: TaxTreatment) {
  if (treatment.kind === "exempt" && other.kind === "exempt") return treatment.reason === other.reason;
  return treatment.kind === other.kind;
}

export function withTaxTreatment(invoice: Invoice, treatment: TaxTreatment, standardRate: number): IdentifiedDraft {
  const draft = editable(invoice);
  if (isSameTreatment(draft.taxTreatment, treatment)) return draft;
  const vatRate = vatRateUnder(treatment, standardRate);
  const taxCategory = taxCategoryOf(treatment, vatRate);
  return withLines(
    { ...draft, taxTreatment: treatment },
    draft.lines.map((line) => ({ ...line, vatRate, taxCategory })),
  );
}

export function withLanguage(invoice: Invoice, language: Language): IdentifiedDraft {
  const draft = editable(invoice);
  return draft.language === language ? draft : { ...draft, language };
}

function inCurrency(money: Money, currency: Currency): Money {
  return sameNumberIn(money.amount, money.currency, currency);
}

function lineInCurrency(line: IdentifiedLine, currency: Currency): IdentifiedLine {
  if (line.kind === "manual") {
    const unitPrice = inCurrency(line.unitPrice, currency);
    return { ...line, unitPrice, amount: manualAmountOf(line.quantity, unitPrice) };
  }
  const rate = inCurrency(line.rate, currency);
  const original = line.original && { ...line.original, rate: inCurrency(line.original.rate, currency) };
  return { ...line, rate, original, amount: amountOf(line.minutes, rate) };
}

export function withCurrency(invoice: Invoice, currency: Currency): IdentifiedDraft {
  const draft = editable(invoice);
  if (draft.currency === currency) return draft;
  return withLines(
    { ...draft, currency },
    draft.lines.map((line) => lineInCurrency(line, currency)),
  );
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
  return { ...invoice, lines, totals: totalsOf(lines, invoice.currency) };
}

function changedLine(line: IdentifiedLine, change: LineChange, treatment: TaxTreatment): IdentifiedLine {
  rejectInvalid({ vatRate: fixedRateProblemOf(treatment, change.vatRate) });
  const { description = line.description, vatRate = line.vatRate } = change;
  const taxCategory = taxCategoryOf(treatment, vatRate);
  if (line.kind === "manual") {
    rejectInvalid({
      duration: change.minutes === undefined ? undefined : "A manual line has a quantity, not hours.",
      rate: change.rate === undefined ? undefined : "A manual line has a unit price, not an hourly rate.",
    });
    const { quantity = line.quantity, unitPrice = line.unitPrice } = change;
    return { ...line, description, vatRate, taxCategory, quantity, unitPrice, amount: manualAmountOf(quantity, unitPrice) };
  }
  rejectInvalid({
    quantity: change.quantity === undefined ? undefined : "A time line has hours, not a quantity.",
    unitPrice: change.unitPrice === undefined ? undefined : "A time line has an hourly rate, not a unit price.",
  });
  const { minutes = line.minutes, rate = line.rate } = change;
  return {
    ...line,
    description,
    vatRate,
    taxCategory,
    minutes,
    rate,
    amount: amountOf(minutes, rate),
    original: line.original ?? { minutes: line.minutes, rate: line.rate },
  };
}

const isSameMoney = (money: Money, other: Money) => money.amount === other.amount && money.currency === other.currency;

function isSameLine(line: InvoiceLine, other: InvoiceLine) {
  const sameAmount = line.description === other.description && line.vatRate === other.vatRate;
  if (line.kind === "manual" && other.kind === "manual") {
    return sameAmount && line.quantity === other.quantity && isSameMoney(line.unitPrice, other.unitPrice);
  }
  if (line.kind === "time" && other.kind === "time") {
    return sameAmount && line.minutes === other.minutes && isSameMoney(line.rate, other.rate);
  }
  return false;
}

const priceOfLine = {
  time: { field: "rate", tooLarge: "The rate and hours make the amount of this line too large." },
  manual: { field: "unitPrice", tooLarge: "The unit price and quantity make the amount of this line too large." },
} as const;

function rejectOutOfRange(invoice: IdentifiedDraft, line: InvoiceLine) {
  const price = line.kind === "manual" ? line.unitPrice : line.rate;
  const { field, tooLarge } = priceOfLine[line.kind];
  const { currency } = invoice;
  rejectInvalid({
    [field]:
      price.currency !== currency
        ? `A line is in the currency of the invoice, ${currency}.`
        : Math.abs(price.amount) > largestAmount || Math.abs(line.amount.amount) > largestAmount
          ? tooLarge
          : undefined,
  });
}

export function withLineChanged(invoice: Invoice, lineId: string, change: LineChange): IdentifiedDraft {
  const draft = editable(invoice);
  const line = lineOn(draft, lineId);
  const changed = changedLine(line, change, draft.taxTreatment);
  if (isSameLine(line, changed)) return draft;
  rejectOutOfRange(draft, changed);
  return withLines(
    draft,
    draft.lines.map((candidate) => (candidate.id === lineId ? changed : candidate)),
  );
}

export function withLineAdded(invoice: Invoice, line: NewManualLine & { id: string }): IdentifiedDraft {
  const draft = editable(invoice);
  rejectInvalid({ vatRate: fixedRateProblemOf(draft.taxTreatment, line.vatRate) });
  const added: IdentifiedLine = {
    ...line,
    kind: "manual",
    amount: manualAmountOf(line.quantity, line.unitPrice),
    taxCategory: taxCategoryOf(draft.taxTreatment, line.vatRate),
  };
  rejectOutOfRange(draft, added);
  return withLines(draft, [...draft.lines, added]);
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

export function lineWithTimeEntry(invoice: Invoice, timeEntryId: string) {
  const line = invoice.lines.find(
    (candidate): candidate is IdentifiedTimeLine =>
      candidate.kind === "time" && candidate.entries.some((entry) => entry.id === timeEntryId),
  );
  if (!line) throw new TimeEntryNotOnInvoice();
  return line;
}

function withoutEntry(line: IdentifiedTimeLine, timeEntryId: string): IdentifiedTimeLine | null {
  const entries = line.entries.filter((entry) => entry.id !== timeEntryId);
  if (line.original) return { ...line, entries };
  if (entries.length === 0) return null;
  const minutes = entries.reduce((sum, entry) => sum + entry.invoicedMinutes, 0);
  return { ...line, entries, minutes, amount: amountOf(minutes, line.rate) };
}

export function withTimeEntryTakenOff(invoice: Invoice, timeEntryId: string): IdentifiedDraft {
  const draft = editable(invoice);
  const line = lineWithTimeEntry(draft, timeEntryId);
  const remaining = withoutEntry(line, timeEntryId);
  if (!remaining) return withoutLine(draft, line.id);
  return withLines(
    draft,
    draft.lines.map((candidate) => (candidate === line ? remaining : candidate)),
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

function lineValuesOf(line: InvoiceLine) {
  const { kind, description, amount, vatRate, taxCategory } = line;
  if (line.kind === "manual") {
    return { kind, description, quantity: line.quantity, unitPrice: line.unitPrice, amount, vatRate, taxCategory };
  }
  return {
    kind,
    description,
    projectId: line.project.id,
    taskId: line.task?.id ?? null,
    minutes: line.minutes,
    rate: line.rate,
    amount,
    vatRate,
    taxCategory,
  };
}

export function auditValuesOf(invoice: InvoiceContent) {
  return {
    clientId: invoice.client.id,
    period: invoice.period,
    taxTreatment: invoice.taxTreatment,
    language: invoice.language,
    currency: invoice.currency,
    lines: invoice.lines.map((line) => ({
      ...lineValuesOf(line),
      timeEntryIds: entriesOf(line).map((entry) => entry.id),
    })),
    totals: invoice.totals,
  };
}

export function lineAuditValuesOf(line: IdentifiedLine) {
  const { id: lineId, kind, description, amount, vatRate, taxCategory } = line;
  if (line.kind === "manual") {
    return { lineId, kind, description, quantity: line.quantity, unitPrice: line.unitPrice, amount, vatRate, taxCategory };
  }
  return { lineId, kind, description, minutes: line.minutes, rate: line.rate, amount, vatRate, taxCategory, original: line.original };
}

export function lineAuditValuesWithEntriesOf(line: IdentifiedLine) {
  return { ...lineAuditValuesOf(line), timeEntryIds: entriesOf(line).map((entry) => entry.id) };
}

export function taxAuditValuesOf(invoice: IdentifiedDraft) {
  return {
    taxTreatment: invoice.taxTreatment,
    lines: invoice.lines.map(({ id: lineId, vatRate, taxCategory }) => ({ lineId, vatRate, taxCategory })),
    totals: invoice.totals,
  };
}
