import {
  and,
  asc,
  creditedTimeEntries,
  desc,
  eq,
  inArray,
  invoiceLines,
  invoicePdfs,
  invoices,
  invoiceXmls,
  members,
  or,
  sql,
  users,
  type Transaction,
} from "@huygen/db";
import type { Actor } from "../identity/identity";
import { personColumns, shownNameOf, userOfMembership } from "../identity/person";
import {
  claimTimeEntries,
  membersOfTimeEntries,
  releaseTimeEntriesAtTheirValidRate,
  timeEntriesOnInvoiceLines,
  type InvoicedTimeEntry,
} from "../tracking/invoiceable-time";
import type { Currency } from "../currency";
import type { NationalVat } from "./national-vat";
import { loadPaidOnByInvoice } from "./invoice-payment";
import { progressOf } from "./invoice-progress";
import { loadSendsByInvoice } from "./invoice-sends";
import { lastPeppolStatuses } from "./peppol-send-log";
import type { TaxTreatment } from "./tax";
import { entriesOf, totalsOf, type CreditNote, type DraftInvoice, type FinalisedInvoice, type Identified, type IdentifiedLine, type Invoice } from "./invoice";

export type { Invoice };

export type InvoiceStatus = Invoice["status"];

interface StoredDocument {
  content: Uint8Array<ArrayBuffer>;
  sha256: string;
}

export type InvoicePdf = StoredDocument;

export interface InvoiceXml extends StoredDocument {
  format: (typeof invoiceXmls.$inferInsert)["format"];
  rulesVersion: string;
}

export type EInvoice = Omit<InvoiceXml, "content">;

const updatedOnConflict = <Column extends { name: string }>(columns: Record<string, Column>) =>
  Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, sql.raw(`excluded.${column.name}`)]));

export async function saveInvoice(transaction: Transaction, actor: Actor, invoice: Identified<DraftInvoice>) {
  await removeLinesNoLongerOn(transaction, actor, invoice);
  await moveLinesAsideToNegativePositions(transaction, actor.workspaceId, invoice.id);
  await upsertAsDraft(transaction, actor.workspaceId, invoice);
  await claimEntriesNotYetOnTheirLine(transaction, actor.workspaceId, invoice.lines);
}

async function upsertAsDraft(
  transaction: Transaction,
  workspaceId: string,
  invoice: Pick<
    Identified<DraftInvoice> | Identified<CreditNote>,
    "id" | "client" | "period" | "invoiceDate" | "dueDate" | "includesTimeSpecification" | "includesPeople" | "taxTreatment" | "language" | "currency" | "lines"
  >,
) {
  const invoiceColumns = {
    clientId: invoices.clientId,
    clientName: invoices.clientName,
    status: invoices.status,
    periodStart: invoices.periodStart,
    periodEnd: invoices.periodEnd,
    invoiceDate: invoices.invoiceDate,
    dueDate: invoices.dueDate,
    includesTimeSpecification: invoices.includesTimeSpecification,
    includesPeople: invoices.includesPeople,
    taxTreatment: invoices.taxTreatment,
    taxExemptionReason: invoices.taxExemptionReason,
    language: invoices.language,
    currency: invoices.currency,
  };
  await transaction
    .insert(invoices)
    .values({
      workspaceId,
      id: invoice.id,
      clientId: invoice.client.id,
      clientName: invoice.client.name,
      status: "draft",
      periodStart: invoice.period.from,
      periodEnd: invoice.period.to,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      includesTimeSpecification: invoice.includesTimeSpecification,
      includesPeople: invoice.includesPeople,
      ...taxTreatmentRow(invoice.taxTreatment),
      language: invoice.language,
      currency: invoice.currency,
    })
    .onConflictDoUpdate({ target: [invoices.workspaceId, invoices.id], set: updatedOnConflict(invoiceColumns) });
  const lineColumns = {
    position: invoiceLines.position,
    description: invoiceLines.description,
    minutes: invoiceLines.minutes,
    quantityThousandths: invoiceLines.quantityThousandths,
    rateAmount: invoiceLines.rateAmount,
    rateCurrency: invoiceLines.rateCurrency,
    amount: invoiceLines.amount,
    vatRateBasisPoints: invoiceLines.vatRateBasisPoints,
    taxCategory: invoiceLines.taxCategory,
    originalMinutes: invoiceLines.originalMinutes,
    originalRateAmount: invoiceLines.originalRateAmount,
  };
  await transaction
    .insert(invoiceLines)
    .values(invoice.lines.map((line, position) => lineRow(workspaceId, invoice.id, line, position)))
    .onConflictDoUpdate({ target: [invoiceLines.workspaceId, invoiceLines.id], set: updatedOnConflict(lineColumns) });
}

function lineRow(workspaceId: string, invoiceId: string, line: IdentifiedLine, position: number) {
  const common = {
    workspaceId,
    id: line.id,
    invoiceId,
    position,
    kind: line.kind,
    description: line.description,
    amount: line.amount.amount,
    vatRateBasisPoints: line.vatRate,
    taxCategory: line.taxCategory,
  };
  if (line.kind === "manual") {
    return {
      ...common,
      quantityThousandths: line.quantity,
      rateAmount: line.unitPrice.amount,
      rateCurrency: line.unitPrice.currency,
    };
  }
  return {
    ...common,
    projectId: line.project.id,
    projectName: line.project.name,
    taskId: line.task?.id ?? null,
    taskName: line.task?.name ?? null,
    minutes: line.minutes,
    rateAmount: line.rate.amount,
    rateCurrency: line.rate.currency,
    originalMinutes: line.original?.minutes ?? null,
    originalRateAmount: line.original?.rate.amount ?? null,
  };
}

async function removeLinesNoLongerOn(transaction: Transaction, actor: Actor, invoice: Identified<DraftInvoice>) {
  const lineIds = new Set(invoice.lines.map((line) => line.id));
  const stored = await transaction
    .select({ id: invoiceLines.id })
    .from(invoiceLines)
    .where(linesOfInvoice(actor.workspaceId, invoice.id));
  const removed = stored.map((line) => line.id).filter((lineId) => !lineIds.has(lineId));
  if (removed.length === 0) return;
  await releaseTimeEntriesAtTheirValidRate(transaction, actor, removed);
  await transaction
    .delete(invoiceLines)
    .where(and(linesOfInvoice(actor.workspaceId, invoice.id), inArray(invoiceLines.id, removed)));
}

async function moveLinesAsideToNegativePositions(transaction: Transaction, workspaceId: string, invoiceId: string) {
  await transaction
    .update(invoiceLines)
    .set({ position: sql`-1 - ${invoiceLines.position}` })
    .where(linesOfInvoice(workspaceId, invoiceId));
}

async function claimEntriesNotYetOnTheirLine(transaction: Transaction, workspaceId: string, lines: IdentifiedLine[]) {
  const claimed = await timeEntriesOnInvoiceLines(
    transaction,
    workspaceId,
    lines.map((line) => line.id),
  );
  for (const line of lines) {
    const onLine = new Set((claimed.get(line.id) ?? []).map((entry) => entry.id));
    const unclaimed = entriesOf(line).filter((entry) => !onLine.has(entry.id));
    if (unclaimed.length > 0) await claimTimeEntries(transaction, workspaceId, line.id, unclaimed);
  }
}

function theInvoice(workspaceId: string, invoiceId: string) {
  return and(eq(invoices.workspaceId, workspaceId), eq(invoices.id, invoiceId));
}

function linesOfInvoice(workspaceId: string, invoiceId: string) {
  return and(eq(invoiceLines.workspaceId, workspaceId), eq(invoiceLines.invoiceId, invoiceId));
}

export async function loadInvoice(
  transaction: Transaction,
  workspaceId: string,
  invoiceId: string,
  { forUpdate = false } = {},
) {
  const query = transaction.select().from(invoices).where(theInvoice(workspaceId, invoiceId));
  const [invoice] = await (forUpdate ? query.for("update") : query);
  if (!invoice) return undefined;
  const rows = await transaction
    .select()
    .from(invoiceLines)
    .where(linesOfInvoice(workspaceId, invoiceId))
    .orderBy(asc(invoiceLines.position));
  const lineIds = rows.map((row) => row.id);
  const entries = await timeEntriesOnInvoiceLines(transaction, workspaceId, lineIds);
  const credited = await creditedTimeEntriesOf(transaction, workspaceId, lineIds);
  const lines = rows.map((row) => lineOf(row, entries.get(row.id) ?? credited.get(row.id) ?? []));
  const related = await transaction
    .select()
    .from(invoices)
    .where(
      and(
        eq(invoices.workspaceId, workspaceId),
        or(eq(invoices.creditedInvoiceId, invoice.id), eq(invoices.id, invoice.creditedInvoiceId ?? invoice.id)),
      ),
    );
  return {
    id: invoice.id,
    ...invoiceOf(invoice, related),
    includesTimeSpecification: invoice.includesTimeSpecification,
    includesPeople: invoice.includesPeople,
    taxTreatment: taxTreatmentOf(invoice),
    language: invoice.language,
    currency: currencyOf(invoice),
    lines,
    totals: totalsOf(lines, currencyOf(invoice)),
  } satisfies Invoice;
}

export async function removeInvoice(transaction: Transaction, actor: Actor, invoiceId: string) {
  const { workspaceId } = actor;
  const lines = await transaction
    .select({ id: invoiceLines.id })
    .from(invoiceLines)
    .where(linesOfInvoice(workspaceId, invoiceId));
  await releaseTimeEntriesAtTheirValidRate(
    transaction,
    actor,
    lines.map((line) => line.id),
  );
  await transaction.delete(invoiceLines).where(linesOfInvoice(workspaceId, invoiceId));
  await transaction.delete(invoices).where(theInvoice(workspaceId, invoiceId));
}

export async function saveFinalisedInvoice(
  transaction: Transaction,
  workspaceId: string,
  invoice: Identified<FinalisedInvoice>,
  pdf: InvoicePdf,
  xml: InvoiceXml,
) {
  const { status, number, invoiceDate, dueDate, taxName, nationalVat } = invoice;
  await transaction
    .update(invoices)
    .set({ status, number, invoiceDate, dueDate, taxName, ...nationalVatRow(nationalVat) })
    .where(theInvoice(workspaceId, invoice.id));
  await saveDocuments(transaction, workspaceId, invoice.id, pdf, xml);
}

async function saveDocuments(transaction: Transaction, workspaceId: string, invoiceId: string, pdf: InvoicePdf, xml: InvoiceXml) {
  await transaction.insert(invoicePdfs).values({ workspaceId, invoiceId, ...pdf });
  await transaction.insert(invoiceXmls).values({ workspaceId, invoiceId, ...xml });
}

export async function saveCreditNote(
  transaction: Transaction,
  workspaceId: string,
  creditNote: Identified<CreditNote>,
  pdf: InvoicePdf,
  xml: InvoiceXml,
) {
  const { id, number, invoiceDate, dueDate, taxName, nationalVat, creditedInvoice } = creditNote;
  await upsertAsDraft(transaction, workspaceId, creditNote);
  await transaction
    .update(invoices)
    .set({ status: "credit_note", number, invoiceDate, dueDate, taxName, ...nationalVatRow(nationalVat), creditedInvoiceId: creditedInvoice.id })
    .where(theInvoice(workspaceId, id));
  await saveDocuments(transaction, workspaceId, id, pdf, xml);
}

export async function recordCreditedTimeEntries(transaction: Transaction, workspaceId: string, invoiceId: string) {
  const lineIds = (
    await transaction.select({ id: invoiceLines.id }).from(invoiceLines).where(linesOfInvoice(workspaceId, invoiceId))
  ).map((line) => line.id);
  const entriesByLine = await timeEntriesOnInvoiceLines(transaction, workspaceId, lineIds);
  const memberOf = await membersOfTimeEntries(
    transaction,
    workspaceId,
    [...entriesByLine.values()].flatMap((entries) => entries.map(({ id }) => id)),
  );
  const records = [...entriesByLine].flatMap(([invoiceLineId, entries]) =>
    entries.map(({ id, date, durationMinutes, note, invoicedMinutes }) => ({
      workspaceId,
      invoiceLineId,
      timeEntryId: id,
      userId: memberOf.get(id)!,
      date,
      durationMinutes,
      note,
      invoicedMinutes,
    })),
  );
  if (records.length > 0) await transaction.insert(creditedTimeEntries).values(records);
  return lineIds;
}

async function creditedTimeEntriesOf(transaction: Transaction, workspaceId: string, invoiceLineIds: string[]) {
  const rows = await transaction
    .select({
      invoiceLineId: creditedTimeEntries.invoiceLineId,
      timeEntryId: creditedTimeEntries.timeEntryId,
      date: creditedTimeEntries.date,
      durationMinutes: creditedTimeEntries.durationMinutes,
      note: creditedTimeEntries.note,
      invoicedMinutes: creditedTimeEntries.invoicedMinutes,
      ...personColumns,
    })
    .from(creditedTimeEntries)
    .leftJoin(members, and(eq(members.workspaceId, creditedTimeEntries.workspaceId), eq(members.userId, creditedTimeEntries.userId)))
    .leftJoin(users, userOfMembership)
    .where(and(eq(creditedTimeEntries.workspaceId, workspaceId), inArray(creditedTimeEntries.invoiceLineId, invoiceLineIds)))
    .orderBy(asc(creditedTimeEntries.date), asc(creditedTimeEntries.timeEntryId));
  const entriesByLine = new Map<string, InvoicedTimeEntry[]>();
  for (const { invoiceLineId, timeEntryId, date, durationMinutes, note, invoicedMinutes, personName, personRemoved } of rows) {
    const person = personName === null ? null : shownNameOf({ personName, personRemoved });
    const entry = { id: timeEntryId, date, durationMinutes, note, invoicedMinutes, person };
    entriesByLine.set(invoiceLineId, [...(entriesByLine.get(invoiceLineId) ?? []), entry]);
  }
  return entriesByLine;
}

export async function loadInvoicePdf(transaction: Transaction, workspaceId: string, invoiceId: string) {
  const [stored] = await transaction
    .select({ content: invoicePdfs.content })
    .from(invoicePdfs)
    .where(and(eq(invoicePdfs.workspaceId, workspaceId), eq(invoicePdfs.invoiceId, invoiceId)));
  if (!stored) throw new Error(`Finalised invoice ${invoiceId} has no stored PDF.`);
  return stored.content;
}

function xmlOfInvoice(workspaceId: string, invoiceId: string) {
  return and(eq(invoiceXmls.workspaceId, workspaceId), eq(invoiceXmls.invoiceId, invoiceId));
}

export async function loadInvoiceXml(transaction: Transaction, workspaceId: string, invoiceId: string) {
  const [stored] = await transaction.select({ content: invoiceXmls.content }).from(invoiceXmls).where(xmlOfInvoice(workspaceId, invoiceId));
  return stored?.content;
}

export async function loadEInvoice(transaction: Transaction, workspaceId: string, invoiceId: string): Promise<EInvoice | null> {
  const [stored] = await transaction
    .select({ format: invoiceXmls.format, rulesVersion: invoiceXmls.rulesVersion, sha256: invoiceXmls.sha256 })
    .from(invoiceXmls)
    .where(xmlOfInvoice(workspaceId, invoiceId));
  return stored ?? null;
}

export async function loadInvoiceSummaries(transaction: Transaction, workspaceId: string, today: string) {
  const rows = await transaction
    .select()
    .from(invoices)
    .where(eq(invoices.workspaceId, workspaceId))
    .orderBy(desc(invoices.createdAt));
  const lines = await transaction.select().from(invoiceLines).where(eq(invoiceLines.workspaceId, workspaceId));
  const peppolStatuses = await lastPeppolStatuses(transaction, workspaceId);
  const sendsByInvoice = await loadSendsByInvoice(transaction, workspaceId);
  const paidOnByInvoice = await loadPaidOnByInvoice(transaction, workspaceId);
  return rows.map((row) => {
    const heading = invoiceOf(row, rows);
    const { status, number, client, period, invoiceDate } = heading;
    const currency = currencyOf(row);
    const sends = sendsByInvoice.get(row.id) ?? [];
    const paidOn = paidOnByInvoice.get(row.id) ?? null;
    return {
      id: row.id,
      status,
      progress: progressOf(heading, sends, paidOn, today),
      paidOn,
      sends,
      number,
      client,
      period,
      invoiceDate,
      language: row.language,
      currency,
      total: totalsOf(lines.filter((line) => line.invoiceId === row.id).map((line) => lineOf(line, [])), currency).total,
      peppolStatus: peppolStatuses.get(row.id) ?? null,
    };
  });
}

type InvoiceHeading =
  | "status"
  | "number"
  | "taxName"
  | "nationalVat"
  | "client"
  | "period"
  | "invoiceDate"
  | "dueDate"
  | "creditNote"
  | "creditedInvoice";

type HeadingOf<Shown> = Shown extends Invoice ? Pick<Shown, InvoiceHeading & keyof Shown> : never;

type InvoiceRow = typeof invoices.$inferSelect;

function invoiceOf(row: InvoiceRow, related: InvoiceRow[]): HeadingOf<Invoice> {
  const client = { id: row.clientId, name: row.clientName };
  const period = { from: row.periodStart, to: row.periodEnd };
  const noCredit = { creditNote: null, creditedInvoice: null };
  if (row.status === "draft") {
    const { invoiceDate, dueDate } = row;
    return { status: row.status, number: null, client, period, invoiceDate, dueDate, ...noCredit };
  }
  const { number, invoiceDate, dueDate, taxName } = fixedHeadingOf(row);
  const heading = { number, taxName, nationalVat: nationalVatOf(row), client, period, invoiceDate, dueDate };
  if (row.status === "credit_note") {
    const credited = fixedHeadingOf(related.find((other) => other.id === row.creditedInvoiceId));
    return {
      status: "credit_note",
      ...heading,
      creditNote: null,
      creditedInvoice: { id: credited.id, number: credited.number, invoiceDate: credited.invoiceDate },
    };
  }
  const creditNote = related.find((other) => other.creditedInvoiceId === row.id);
  if (creditNote) {
    return {
      status: "credited",
      ...heading,
      creditNote: { id: creditNote.id, number: fixedHeadingOf(creditNote).number },
      creditedInvoice: null,
    };
  }
  return { status: "finalised", ...heading, ...noCredit };
}

function fixedHeadingOf(row: InvoiceRow | undefined) {
  if (!row) throw new Error("A credit note refers to an invoice that cannot be found.");
  const { id, number, invoiceDate, dueDate, taxName } = row;
  if (number === null || invoiceDate === null || dueDate === null || taxName === null) {
    throw new Error(`Finalised invoice ${id} has no number, no fixed dates or no tax name.`);
  }
  return { id, number, invoiceDate, dueDate, taxName };
}

function currencyOf(row: InvoiceRow) {
  return row.currency as Currency;
}

function nationalVatRow(nationalVat: NationalVat | null) {
  return {
    nationalVatAmount: nationalVat?.amount.amount ?? null,
    nationalVatCurrency: nationalVat?.amount.currency ?? null,
    exchangeRateSource: nationalVat?.rate.source ?? null,
    exchangeRateDate: nationalVat?.rate.date ?? null,
    exchangeRateFromPerEuro: nationalVat?.rate.perEuro.from ?? null,
    exchangeRateToPerEuro: nationalVat?.rate.perEuro.to ?? null,
  };
}

function nationalVatOf(row: InvoiceRow): NationalVat | null {
  const { nationalVatAmount: amount, nationalVatCurrency: to, exchangeRateSource: source, exchangeRateDate: date } = row;
  const { exchangeRateFromPerEuro: fromPerEuro, exchangeRateToPerEuro: toPerEuro } = row;
  if (amount === null || to === null || source === null || date === null || fromPerEuro === null || toPerEuro === null) return null;
  return {
    amount: { amount, currency: to as Currency },
    rate: { from: row.currency, to, date, source, perEuro: { from: fromPerEuro, to: toPerEuro } },
  };
}

function taxTreatmentRow(treatment: TaxTreatment) {
  return { taxTreatment: treatment.kind, taxExemptionReason: treatment.kind === "exempt" ? treatment.reason : null };
}

function taxTreatmentOf({ id, taxTreatment: kind, taxExemptionReason: reason }: InvoiceRow): TaxTreatment {
  if (kind !== "exempt") return { kind };
  if (reason === null) throw new Error(`Exempt invoice ${id} has no exemption reason.`);
  return { kind, reason };
}

function lineOf(row: typeof invoiceLines.$inferSelect, entries: InvoicedTimeEntry[]): IdentifiedLine {
  const currency = row.rateCurrency as Currency;
  const rate = { amount: row.rateAmount, currency };
  const common = {
    id: row.id,
    description: row.description,
    amount: { amount: row.amount, currency },
    vatRate: row.vatRateBasisPoints,
    taxCategory: row.taxCategory,
  };
  if (row.kind === "manual") return { ...common, kind: "manual", quantity: row.quantityThousandths!, unitPrice: rate };
  return {
    ...common,
    kind: "time",
    project: { id: row.projectId!, name: row.projectName! },
    task: row.taskId === null ? null : { id: row.taskId, name: row.taskName! },
    minutes: row.minutes!,
    rate,
    original:
      row.originalMinutes === null
        ? null
        : { minutes: row.originalMinutes, rate: { amount: row.originalRateAmount!, currency } },
    entries,
  };
}

export async function draftIdsOf(transaction: Transaction, workspaceId: string, clientId?: string, { forUpdate = false } = {}) {
  const query = transaction
    .select({ id: invoices.id })
    .from(invoices)
    .where(
      and(
        eq(invoices.workspaceId, workspaceId),
        eq(invoices.status, "draft"),
        clientId === undefined ? undefined : eq(invoices.clientId, clientId),
      ),
    )
    .orderBy(asc(invoices.createdAt));
  const rows = await (forUpdate ? query.for("update") : query);
  return rows.map((row) => row.id);
}

export async function workspaceHasFinalisedInvoices(transaction: Transaction, workspaceId: string) {
  const [finalised] = await transaction
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.workspaceId, workspaceId), inArray(invoices.status, ["finalised", "credit_note"])))
    .limit(1);
  return finalised !== undefined;
}

export async function hasFinalisedInvoices(transaction: Transaction, workspaceId: string, clientId: string) {
  const [finalised] = await transaction
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.workspaceId, workspaceId), eq(invoices.clientId, clientId), inArray(invoices.status, ["finalised", "credit_note"])))
    .limit(1);
  return finalised !== undefined;
}
