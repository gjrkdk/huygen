import { desc, eq, inWorkspace, invoiceLines, invoices, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { totalsOf } from "./invoice";
import { invoiceOf, lineOf } from "./invoice-store";

export function listInvoices(database: Database, actor: Actor) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const rows = await transaction
      .select()
      .from(invoices)
      .where(eq(invoices.workspaceId, actor.workspaceId))
      .orderBy(desc(invoices.createdAt));
    const lines = await transaction.select().from(invoiceLines).where(eq(invoiceLines.workspaceId, actor.workspaceId));
    const linesByInvoice = new Map<string, ReturnType<typeof lineOf>[]>();
    for (const line of lines) linesByInvoice.set(line.invoiceId, [...(linesByInvoice.get(line.invoiceId) ?? []), lineOf(line)]);
    return rows.map((row) => ({
      id: row.id,
      ...invoiceOf(row),
      total: totalsOf(linesByInvoice.get(row.id)!).total,
    }));
  });
}
