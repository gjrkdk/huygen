import { and, asc, desc, eq, inArray, invoiceLines, invoices, sql, type Transaction } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { claimTimeEntries, releaseTimeEntriesAtTheirValidRate, timeEntriesOnInvoiceLines } from "../tracking/invoiceable-time";
import type { Money } from "../tracking/project";
import { totalsOf, type IdentifiedLine, type Invoice } from "./invoice";

const updatedOnConflict = <Column extends { name: string }>(columns: Record<string, Column>) =>
  Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, sql.raw(`excluded.${column.name}`)]));

export async function saveInvoice(transaction: Transaction, actor: Actor, invoice: Invoice) {
  const { workspaceId } = actor;
  const invoiceColumns = {
    clientId: invoices.clientId,
    clientName: invoices.clientName,
    status: invoices.status,
    periodStart: invoices.periodStart,
    periodEnd: invoices.periodEnd,
  };
  await transaction
    .insert(invoices)
    .values({
      workspaceId,
      id: invoice.id,
      clientId: invoice.client.id,
      clientName: invoice.client.name,
      status: invoice.status,
      periodStart: invoice.period.from,
      periodEnd: invoice.period.to,
    })
    .onConflictDoUpdate({ target: [invoices.workspaceId, invoices.id], set: updatedOnConflict(invoiceColumns) });
  await removeLinesNoLongerOn(transaction, actor, invoice);
  await moveLinesAsideToNegativePositions(transaction, workspaceId, invoice.id);
  const lineColumns = {
    position: invoiceLines.position,
    description: invoiceLines.description,
    minutes: invoiceLines.minutes,
    rateAmount: invoiceLines.rateAmount,
    rateCurrency: invoiceLines.rateCurrency,
    amount: invoiceLines.amount,
    vatRateBasisPoints: invoiceLines.vatRateBasisPoints,
    originalMinutes: invoiceLines.originalMinutes,
    originalRateAmount: invoiceLines.originalRateAmount,
  };
  await transaction
    .insert(invoiceLines)
    .values(invoice.lines.map((line, position) => lineRow(workspaceId, invoice.id, line, position)))
    .onConflictDoUpdate({ target: [invoiceLines.workspaceId, invoiceLines.id], set: updatedOnConflict(lineColumns) });
  await claimEntriesNotYetOnTheirLine(transaction, workspaceId, invoice.lines);
}

function lineRow(workspaceId: string, invoiceId: string, line: IdentifiedLine, position: number) {
  return {
    workspaceId,
    id: line.id,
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
    originalMinutes: line.original?.minutes ?? null,
    originalRateAmount: line.original?.rate.amount ?? null,
  };
}

async function removeLinesNoLongerOn(transaction: Transaction, actor: Actor, invoice: Invoice) {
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
    const unclaimed = line.entries.map((entry) => entry.id).filter((entryId) => !onLine.has(entryId));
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

function lineOf(row: typeof invoiceLines.$inferSelect): Omit<IdentifiedLine, "entries"> {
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
