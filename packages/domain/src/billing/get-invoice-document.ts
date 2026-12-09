import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { sellerDetailsOf } from "../identity/workspace-settings";
import { clientDetailsOf } from "../tracking/client";
import { existingInvoice } from "./get-invoice";

export type InvoiceDocument = Awaited<ReturnType<typeof getInvoiceDocument>>;

export function getInvoiceDocument(database: Database, actor: Actor, invoiceId: string) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, actor.workspaceId, invoiceId);
    const seller = await sellerDetailsOf(transaction, actor.workspaceId);
    const client = await clientDetailsOf(transaction, actor.workspaceId, invoice.client.id);
    return { invoice, seller, client, paymentTermDays: client.paymentTermDays ?? seller.paymentTermDays };
  });
}
