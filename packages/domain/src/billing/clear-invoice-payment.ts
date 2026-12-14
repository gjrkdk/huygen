import { inWorkspace, type Database } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { validatedToday } from "./invoice-dates";
import { changePayment } from "./invoice-payment";

export async function clearInvoicePayment(database: Database, actor: Actor, invoiceId: string, today = todayInUtc()) {
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, (transaction) => changePayment(transaction, actor, invoiceId, null, today));
}
