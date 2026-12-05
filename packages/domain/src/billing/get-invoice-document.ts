import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { sellerDetailsOf } from "../identity/workspace-settings";
import { clientDetailsOf } from "../tracking/client";
import { isUuid } from "../tracking/project";
import { InvoiceNotFound } from "./invoice-errors";
import { loadInvoice } from "./invoice-store";

export type InvoiceDocument = Awaited<ReturnType<typeof getInvoiceDocument>>;

export async function getInvoiceDocument(database: Database, actor: Actor, invoiceId: string) {
  if (!isUuid(invoiceId)) throw new InvoiceNotFound();
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const invoice = await loadInvoice(transaction, actor.workspaceId, invoiceId);
    if (!invoice) throw new InvoiceNotFound();
    return {
      invoice,
      seller: await sellerDetailsOf(transaction, actor.workspaceId),
      client: await clientDetailsOf(transaction, actor.workspaceId, invoice.client.id),
    };
  });
}
