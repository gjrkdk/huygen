import type { Transaction } from "@huygen/db";
import { isUuid } from "../tracking/project";
import { InvoiceIsNotADraft, InvoiceLineNotFound, InvoiceNotFound } from "./invoice-errors";
import { loadInvoice, type Invoice } from "./invoice-store";

export async function editableDraft(transaction: Transaction, workspaceId: string, invoiceId: string) {
  const invoice = isUuid(invoiceId) ? await loadInvoice(transaction, workspaceId, invoiceId, { forUpdate: true }) : undefined;
  if (!invoice) throw new InvoiceNotFound();
  if (invoice.status !== "draft") throw new InvoiceIsNotADraft();
  return invoice;
}

export function lineOn(invoice: Invoice, lineId: string) {
  const line = invoice.lines.find((candidate) => candidate.id === lineId);
  if (!line) throw new InvoiceLineNotFound();
  return line;
}
