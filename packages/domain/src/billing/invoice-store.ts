import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, invoiceLines, invoicePdfs, invoices, type Transaction } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { claimTimeEntries, releaseTimeEntriesAtTheirValidRate, timeEntriesOnInvoiceLines } from "../tracking/invoiceable-time";
import type { Money } from "../tracking/project";
import { totalsOf, type DraftInvoice, type FinalisedInvoice, type InvoiceLine } from "./invoice";

export type InvoiceStatus = (typeof invoices.$inferSelect)["status"];

export type Invoice = (DraftInvoice | FinalisedInvoice) & { id: string };

export interface InvoicePdf {
  content: Uint8Array<ArrayBuffer>;
  sha256: string;
}

export async function saveInvoice(transaction: Transaction, workspaceId: string, invoice: DraftInvoice) {
  const invoiceId = randomUUID();
  await transaction.insert(invoices).values({
    workspaceId,
    id: invoiceId,
    clientId: invoice.client.id,
    clientName: invoice.client.name,
    status: invoice.status,
    periodStart: invoice.period.from,
    periodEnd: invoice.period.to,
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
  const entries = await timeEntriesOnInvoiceLines(
    transaction,
    workspaceId,
    rows.map((row) => row.id),
  );
  const lines = rows.map((row) => ({ ...lineOf(row), entries: entries.get(row.id) ?? [] }));
  return {
    id: invoice.id,
    ...invoiceOf(invoice),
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
    const { status, number, client, period, invoiceDate } = invoiceOf(row);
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

type InvoiceHeading = "status" | "number" | "client" | "period" | "invoiceDate" | "dueDate";

function invoiceOf(row: typeof invoices.$inferSelect): Pick<DraftInvoice, InvoiceHeading> | Pick<FinalisedInvoice, InvoiceHeading> {
  const client = { id: row.clientId, name: row.clientName };
  const period = { from: row.periodStart, to: row.periodEnd };
  if (row.status === "draft") {
    return { status: row.status, number: null, client, period, invoiceDate: row.invoiceDate, dueDate: row.dueDate };
  }
  const { number, invoiceDate, dueDate } = row;
  if (number === null || invoiceDate === null || dueDate === null) {
    throw new Error(`Finalised invoice ${row.id} has no number or no fixed dates.`);
  }
  return { status: row.status, number, client, period, invoiceDate, dueDate };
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
