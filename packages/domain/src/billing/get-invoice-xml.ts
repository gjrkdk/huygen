import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { existingInvoice } from "./get-invoice";
import { InvoiceXmlNotFound } from "./invoice-errors";
import { loadInvoiceXml } from "./invoice-store";

export function getInvoiceXml(database: Database, actor: Actor, invoiceId: string) {
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, workspaceId, invoiceId);
    const content = invoice.status === "draft" ? undefined : await loadInvoiceXml(transaction, workspaceId, invoice.id);
    if (!content) throw new InvoiceXmlNotFound();
    return { invoice, content };
  });
}
