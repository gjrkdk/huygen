import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, invoiceLines, invoices, type Transaction } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { claimTimeEntries, releaseTimeEntriesAtTheirValidRate, timeEntriesOnInvoiceLines } from "../tracking/invoiceable-time";
import type { Money } from "../tracking/project";
import { totalsOf, type DraftInvoice, type InvoiceLine } from "./invoice";

export type StoredInvoiceLine = InvoiceLine & { id: string };

export type Invoice = Omit<DraftInvoice, "lines"> & { id: string; lines: StoredInvoiceLine[] };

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
      description: line.description,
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
      line.entries.map((entry) => entry.id),
    );
  }
  return invoiceId;
}

function theInvoice(workspaceId: string, invoiceId: string) {
  return and(eq(invoices.workspaceId, workspaceId), eq(invoices.id, invoiceId));
}

function theLine(workspaceId: string, lineId: string) {
  return and(eq(invoiceLines.workspaceId, workspaceId), eq(invoiceLines.id, lineId));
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
  return { id: invoice.id, ...invoiceOf(invoice), lines, totals: totalsOf(lines) } satisfies Invoice;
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

export async function removeInvoiceLine(transaction: Transaction, actor: Actor, lineId: string) {
  await releaseTimeEntriesAtTheirValidRate(transaction, actor, [lineId]);
  await transaction
    .delete(invoiceLines)
    .where(theLine(actor.workspaceId, lineId));
}

export async function reorderInvoiceLines(transaction: Transaction, workspaceId: string, lineIds: string[]) {
  const placeAt = async (positionOf: (index: number) => number) => {
    for (const [index, lineId] of lineIds.entries()) {
      await transaction
        .update(invoiceLines)
        .set({ position: positionOf(index) })
        .where(theLine(workspaceId, lineId));
    }
  };
  await placeAt((index) => -1 - index);
  await placeAt((index) => index);
}

export async function loadInvoiceSummaries(transaction: Transaction, workspaceId: string) {
  const rows = await transaction
    .select()
    .from(invoices)
    .where(eq(invoices.workspaceId, workspaceId))
    .orderBy(desc(invoices.createdAt));
  const lines = await transaction.select().from(invoiceLines).where(eq(invoiceLines.workspaceId, workspaceId));
  return rows.map((row) => ({
    id: row.id,
    ...invoiceOf(row),
    total: totalsOf(lines.filter((line) => line.invoiceId === row.id).map(lineOf)).total,
  }));
}

function invoiceOf(row: typeof invoices.$inferSelect) {
  return {
    status: row.status,
    number: null,
    client: { id: row.clientId, name: row.clientName },
    period: { from: row.periodStart, to: row.periodEnd },
  } as const;
}

export async function updateInvoiceLine(transaction: Transaction, workspaceId: string, line: StoredInvoiceLine) {
  await transaction
    .update(invoiceLines)
    .set({
      description: line.description,
      minutes: line.minutes,
      rateAmount: line.rate.amount,
      rateCurrency: line.rate.currency,
      amount: line.amount.amount,
      vatRateBasisPoints: line.vatRate,
      originalMinutes: line.original?.minutes ?? null,
      originalRateAmount: line.original?.rate.amount ?? null,
    })
    .where(theLine(workspaceId, line.id));
}

function lineOf(row: typeof invoiceLines.$inferSelect): Omit<StoredInvoiceLine, "entries"> {
  const currency = row.rateCurrency as Money["currency"];
  return {
    id: row.id,
    description: row.description,
    project: { id: row.projectId, name: row.projectName },
    task: row.taskId === null ? null : { id: row.taskId, name: row.taskName! },
    minutes: row.minutes,
    rate: { amount: row.rateAmount, currency },
    amount: { amount: row.amount, currency },
    vatRate: row.vatRateBasisPoints,
    original:
      row.originalMinutes === null
        ? null
        : { minutes: row.originalMinutes, rate: { amount: row.originalRateAmount!, currency } },
  };
}
