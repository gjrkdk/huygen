import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { isUuid } from "../tracking/project";
import { InvoiceNotFound } from "./invoice-errors";
import { loadInvoice } from "./invoice-store";

export async function getInvoice(database: Database, actor: Actor, invoiceId: string) {
  if (!isUuid(invoiceId)) throw new InvoiceNotFound();
  const invoice = await inWorkspace(database, actor.workspaceId, (transaction) =>
    loadInvoice(transaction, actor.workspaceId, invoiceId),
  );
  if (!invoice) throw new InvoiceNotFound();
  return invoice;
}
