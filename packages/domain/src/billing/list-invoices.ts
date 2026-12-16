import { inWorkspace, type Database } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { validatedToday } from "./invoice-dates";
import { matchesProgressFilter, type ProgressFilter } from "./invoice-progress";
import { loadInvoiceSummaries } from "./invoice-store";
import { refuseUnlessAdmin } from "../identity/admins-only";

export interface InvoiceFilter {
  progress?: ProgressFilter | undefined;
}

export function listInvoices(database: Database, actor: Actor, { progress }: InvoiceFilter = {}, today = todayInUtc()) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const summaries = await loadInvoiceSummaries(transaction, actor.workspaceId, today);
    return progress ? summaries.filter((summary) => matchesProgressFilter(progress, summary)) : summaries;
  });
}
