import type { Transaction } from "@huygen/db";
import { isUuid } from "../tracking/project";
import { editable } from "./invoice";
import { InvoiceNotFound } from "./invoice-errors";
import { loadInvoice } from "./invoice-store";

export async function editableDraft(transaction: Transaction, workspaceId: string, invoiceId: string) {
  const invoice = isUuid(invoiceId) ? await loadInvoice(transaction, workspaceId, invoiceId, { forUpdate: true }) : undefined;
  if (!invoice) throw new InvoiceNotFound();
  return editable(invoice);
}
