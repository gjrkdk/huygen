import { inWorkspace, type Database, type Transaction } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { isUuid } from "../tracking/project";
import { InvoiceNotFound } from "./invoice-errors";
import { loadInvoice } from "./invoice-store";

export async function existingInvoice(transaction: Transaction, workspaceId: string, invoiceId: string) {
  const invoice = isUuid(invoiceId) ? await loadInvoice(transaction, workspaceId, invoiceId) : undefined;
  if (!invoice) throw new InvoiceNotFound();
  return invoice;
}

export function getInvoice(database: Database, actor: Actor, invoiceId: string) {
  return inWorkspace(database, actor.workspaceId, (transaction) =>
    existingInvoice(transaction, actor.workspaceId, invoiceId),
  );
}
