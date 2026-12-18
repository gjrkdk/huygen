import { and, asc, eq, gte, inArray, invoiceSends, lt, peppolSends, sql, type Transaction } from "@huygen/db";
import { addDays } from "../calendar-date";

export type InvoiceSendMethod = "email" | "peppol" | "manual";

export interface InvoiceSend {
  id: string;
  method: InvoiceSendMethod;
  occurredAt: Date;
  recipients: string[];
}

export async function loadSendsByInvoice(transaction: Transaction, workspaceId: string, invoiceIds?: string[]) {
  const ownInvoices = (column: typeof invoiceSends.invoiceId | typeof peppolSends.invoiceId) =>
    invoiceIds ? inArray(column, invoiceIds) : undefined;
  const recorded = await transaction
    .select()
    .from(invoiceSends)
    .where(and(eq(invoiceSends.workspaceId, workspaceId), ownInvoices(invoiceSends.invoiceId)))
    .orderBy(asc(invoiceSends.occurredAt), asc(invoiceSends.id));
  const delivered = await transaction
    .select()
    .from(peppolSends)
    .where(and(eq(peppolSends.workspaceId, workspaceId), eq(peppolSends.status, "delivered"), ownInvoices(peppolSends.invoiceId)));
  const sends = [
    ...recorded.map(({ invoiceId, id, method, occurredAt, recipients }) => ({ invoiceId, send: { id, method, occurredAt, recipients } })),
    ...delivered.map(({ invoiceId, id, occurredAt }) => ({
      invoiceId,
      send: { id, method: "peppol" as const, occurredAt, recipients: [] },
    })),
  ].sort((a, b) => a.send.occurredAt.getTime() - b.send.occurredAt.getTime() || a.send.id.localeCompare(b.send.id));
  const byInvoice = new Map<string, InvoiceSend[]>();
  for (const { invoiceId, send } of sends) byInvoice.set(invoiceId, [...(byInvoice.get(invoiceId) ?? []), send]);
  return byInvoice;
}

export async function loadSends(transaction: Transaction, workspaceId: string, invoiceId: string) {
  return (await loadSendsByInvoice(transaction, workspaceId, [invoiceId])).get(invoiceId) ?? [];
}

export async function appendSend(
  transaction: Transaction,
  workspaceId: string,
  invoiceId: string,
  method: (typeof invoiceSends.$inferInsert)["method"],
  recipients: string[] = [],
) {
  const [row] = await transaction.insert(invoiceSends).values({ workspaceId, invoiceId, method, recipients }).returning();
  return { id: row!.id, method: row!.method, occurredAt: row!.occurredAt, recipients: row!.recipients };
}

export async function countEmailSendsOnDay(transaction: Transaction, workspaceId: string, day: string) {
  await transaction.execute(sql`select pg_advisory_xact_lock(hashtext(${`email-sends:${workspaceId}`}))`);
  const [sends] = await transaction
    .select({ total: sql<number>`count(*)::int` })
    .from(invoiceSends)
    .where(
      and(
        eq(invoiceSends.workspaceId, workspaceId),
        eq(invoiceSends.method, "email"),
        gte(invoiceSends.occurredAt, new Date(`${day}T00:00:00Z`)),
        lt(invoiceSends.occurredAt, new Date(`${addDays(day, 1)}T00:00:00Z`)),
      ),
    );
  return sends!.total;
}
