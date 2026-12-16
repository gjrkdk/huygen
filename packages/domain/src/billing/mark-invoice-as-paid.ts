import { inWorkspace, type Database } from "@huygen/db";
import { isCalendarDate, todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { validatedToday } from "./invoice-dates";
import { changePayment } from "./change-payment";
import { refuseUnlessAdmin } from "../identity/admins-only";

export interface Payment {
  paidOn: string;
}

export async function markInvoiceAsPaid(database: Database, actor: Actor, invoiceId: string, { paidOn }: Payment, today = todayInUtc()) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  rejectInvalid({ paidOn: isCalendarDate(paidOn) ? undefined : "Give the payment date, such as 2026-12-10." });
  return inWorkspace(database, actor.workspaceId, (transaction) => changePayment(transaction, actor, invoiceId, paidOn, today));
}
