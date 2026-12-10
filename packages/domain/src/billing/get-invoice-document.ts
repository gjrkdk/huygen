import { inWorkspace, type Database } from "@huygen/db";
import { todayInUtc } from "../tracking/project-rate";
import type { Actor } from "../identity/identity";
import { existingInvoice } from "./get-invoice";
import { partiesAndDatesOf, validatedToday } from "./invoice-dates";

export type InvoiceDocument = Awaited<ReturnType<typeof getInvoiceDocument>>;

export function getInvoiceDocument(database: Database, actor: Actor, invoiceId: string, today = todayInUtc()) {
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, actor.workspaceId, invoiceId);
    const { seller, client, paymentTermDays, datesThatApply } = await partiesAndDatesOf(
      transaction,
      actor.workspaceId,
      invoice,
      today,
    );
    return { invoice: { ...invoice, paymentTermDays, datesThatApply }, seller, client };
  });
}
