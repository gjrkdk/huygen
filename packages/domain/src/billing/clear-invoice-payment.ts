import { inWorkspace, type Database } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { validatedToday } from "./invoice-dates";
import { changePayment } from "./change-payment";
import { refuseUnlessAdmin } from "../identity/admins-only";

export async function clearInvoicePayment(database: Database, actor: Actor, invoiceId: string, today = todayInUtc()) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, (transaction) => changePayment(transaction, actor, invoiceId, null, today));
}
