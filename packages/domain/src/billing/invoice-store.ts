import { randomUUID } from "node:crypto";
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
  or,
  type Transaction,
} from "@huygen/db";
import type { Actor } from "../identity/identity";
import {
  claimTimeEntries,
  releaseTimeEntriesAtTheirValidRate,
  timeEntriesOnInvoiceLines,
  type InvoicedTimeEntry,
} from "../tracking/invoiceable-time";
import type { Money } from "../tracking/project";
import {
  totalsOf,
  type CreditedInvoice,
  type CreditNote,
  type DraftInvoice,
  type FinalisedInvoice,
  type InvoiceLine,
} from "./invoice";

export type Invoice = (DraftInvoice | FinalisedInvoice | CreditedInvoice | CreditNote) & { id: string };

export type InvoiceStatus = Invoice["status"];

export interface InvoicePdf {
  content: Uint8Array<ArrayBuffer>;
  sha256: string;
}

export async function saveInvoice(transaction: Transaction, workspaceId: string, invoice: DraftInvoice) {
  const { invoiceId, lines } = await insertAsDraft(transaction, workspaceId, invoice);
  for (const { id, line } of lines) {
    await claimTimeEntries(
      transaction,
      workspaceId,
      id,
      line.entries,
    );
  }
  return invoiceId;
}

async function insertAsDraft(
  transaction: Transaction,
  workspaceId: string,
  invoice: Pick<DraftInvoice | CreditNote, "client" | "period" | "includesTimeSpecification" | "lines">,
  invoiceId: string = randomUUID(),
) {
  await transaction.insert(invoices).values({
    workspaceId,
    id: invoiceId,
    clientId: invoice.client.id,
    clientName: invoice.client.name,
    status: "draft",
    periodStart: invoice.period.from,
    periodEnd: invoice.period.to,
    includesTimeSpecification: invoice.includesTimeSpecification,
  });
  const lines = invoice.lines.map((line) => ({ id: randomUUID(), line }));
  await transaction.insert(invoiceLines).values(
    lines.map(({ id, line }, position) => ({
      workspaceId,
      id,
      invoiceId,
      position,
      projectId: line.project.id,
      projectName: line.project.name,
      taskId: line.task?.id ?? null,
      taskName: line.task?.name ?? null,
      minutes: line.minutes,
      rateAmount: line.rate.amount,
      rateCurrency: line.rate.currency,
      amount: line.amount.amount,
      vatRateBasisPoints: line.vatRate,
    })),
  );
  return { invoiceId, lines };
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
  const lines = rows.map((row) => ({ ...lineOf(row), entries: entries.get(row.id) ?? credited.get(row.id) ?? [] }));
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
    lines,
    totals: totalsOf(lines),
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
  invoice: FinalisedInvoice & { id: string },
  pdf: InvoicePdf,
) {
  const { status, number, invoiceDate, dueDate } = invoice;
  await transaction
    .update(invoices)
    .set({ status, number, invoiceDate, dueDate })
    .where(theInvoice(workspaceId, invoice.id));
  await transaction.insert(invoicePdfs).values({ workspaceId, invoiceId: invoice.id, ...pdf });
}

export async function saveCreditNote(
  transaction: Transaction,
  workspaceId: string,
  creditNote: CreditNote & { id: string },
  pdf: InvoicePdf,
) {
  const { id, number, invoiceDate, dueDate, creditedInvoice } = creditNote;
  await insertAsDraft(transaction, workspaceId, creditNote, id);
  await transaction
    .update(invoices)
    .set({ status: "credit_note", number, invoiceDate, dueDate, creditedInvoiceId: creditedInvoice.id })
    .where(theInvoice(workspaceId, id));
  await transaction.insert(invoicePdfs).values({ workspaceId, invoiceId: id, ...pdf });
}

export async function recordCreditedTimeEntries(transaction: Transaction, workspaceId: string, invoiceId: string) {
  const lineIds = (
    await transaction.select({ id: invoiceLines.id }).from(invoiceLines).where(linesOfInvoice(workspaceId, invoiceId))
  ).map((line) => line.id);
  const entriesByLine = await timeEntriesOnInvoiceLines(transaction, workspaceId, lineIds);
  const records = [...entriesByLine].flatMap(([invoiceLineId, entries]) =>
    entries.map(({ id, ...entry }) => ({ workspaceId, invoiceLineId, timeEntryId: id, ...entry })),
  );
  if (records.length > 0) await transaction.insert(creditedTimeEntries).values(records);
  return lineIds;
}

async function creditedTimeEntriesOf(transaction: Transaction, workspaceId: string, invoiceLineIds: string[]) {
  const rows = await transaction
    .select()
    .from(creditedTimeEntries)
    .where(and(eq(creditedTimeEntries.workspaceId, workspaceId), inArray(creditedTimeEntries.invoiceLineId, invoiceLineIds)))
    .orderBy(asc(creditedTimeEntries.date), asc(creditedTimeEntries.timeEntryId));
  const entriesByLine = new Map<string, InvoicedTimeEntry[]>();
  for (const { invoiceLineId, timeEntryId, date, durationMinutes, note, invoicedMinutes } of rows) {
    const entry = { id: timeEntryId, date, durationMinutes, note, invoicedMinutes };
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

export async function loadInvoiceSummaries(transaction: Transaction, workspaceId: string) {
  const rows = await transaction
    .select()
    .from(invoices)
    .where(eq(invoices.workspaceId, workspaceId))
    .orderBy(desc(invoices.createdAt));
  const lines = await transaction.select().from(invoiceLines).where(eq(invoiceLines.workspaceId, workspaceId));
  return rows.map((row) => {
    const { status, number, client, period, invoiceDate } = invoiceOf(row, rows);
    return {
      id: row.id,
      status,
      number,
      client,
      period,
      invoiceDate,
      total: totalsOf(lines.filter((line) => line.invoiceId === row.id).map(lineOf)).total,
    };
  });
}

type InvoiceHeading = "status" | "number" | "client" | "period" | "invoiceDate" | "dueDate" | "creditNote" | "creditedInvoice";

type HeadingOf<Shown> = Shown extends Invoice ? Pick<Shown, InvoiceHeading> : never;

type InvoiceRow = typeof invoices.$inferSelect;

function invoiceOf(row: InvoiceRow, related: InvoiceRow[]): HeadingOf<Invoice> {
  const client = { id: row.clientId, name: row.clientName };
  const period = { from: row.periodStart, to: row.periodEnd };
  const noCredit = { creditNote: null, creditedInvoice: null };
  if (row.status === "draft") {
    return { status: row.status, number: null, client, period, invoiceDate: row.invoiceDate, dueDate: row.dueDate, ...noCredit };
  }
  const { number, invoiceDate, dueDate } = fixedHeadingOf(row);
  const heading = { number, client, period, invoiceDate, dueDate };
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
  const { id, number, invoiceDate, dueDate } = row;
  if (number === null || invoiceDate === null || dueDate === null) {
    throw new Error(`Finalised invoice ${id} has no number or no fixed dates.`);
  }
  return { id, number, invoiceDate, dueDate };
}

function lineOf(row: typeof invoiceLines.$inferSelect): Omit<InvoiceLine, "entries"> {
  const currency = row.rateCurrency as Money["currency"];
  return {
    project: { id: row.projectId, name: row.projectName },
    task: row.taskId === null ? null : { id: row.taskId, name: row.taskName! },
    minutes: row.minutes,
    rate: { amount: row.rateAmount, currency },
    amount: { amount: row.amount, currency },
    vatRate: row.vatRateBasisPoints,
  };
}
