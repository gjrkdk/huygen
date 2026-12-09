import type { InvoicedTimeEntry, UninvoicedTimeEntry } from "../tracking/invoiceable-time";
import type { Money } from "../tracking/project";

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

export function changedLine<Line extends InvoiceLine>(line: Line, change: LineChange): Line {
  const changed = { ...line, ...change };
  return {
    ...changed,
    amount: amountOf(changed.minutes, changed.rate),
    original: line.original ?? { minutes: line.minutes, rate: line.rate },
  };
}

export function isSameLine(line: InvoiceLine, other: InvoiceLine) {
  return (
    line.description === other.description &&
    line.minutes === other.minutes &&
    line.rate.amount === other.rate.amount &&
    line.rate.currency === other.rate.currency &&
    line.vatRate === other.vatRate
  );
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

export function lineAuditValuesOf({ id, description, minutes, rate, amount, vatRate, original }: InvoiceLine & { id: string }) {
  return { lineId: id, description, minutes, rate, amount, vatRate, original };
}
