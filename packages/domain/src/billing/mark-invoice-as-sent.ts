import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { estimatingRateIn } from "./national-vat";
import { existingInvoice, withDatesThatApply } from "./get-invoice";
import { validatedToday } from "./invoice-dates";
import { InvoiceNotSendable } from "./invoice-errors";
import { appendSend, loadSends } from "./invoice-sends";
import { refuseUnlessAdmin } from "../identity/admins-only";

export function markInvoiceAsSent(database: Database, actor: Actor, invoiceId: string, today = todayInUtc()) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true });
    if (invoice.status === "draft") throw new InvoiceNotSendable();
    const before = await loadSends(transaction, workspaceId, invoice.id);
    const send = await appendSend(transaction, workspaceId, invoice.id, "manual");
    await recordAudit(transaction, actor, {
      action: "invoice.marked_as_sent",
      subjectId: invoice.id,
      before: { sends: before.length },
      after: { sendId: send.id, method: send.method, occurredAt: send.occurredAt },
    });
    return withDatesThatApply(transaction, workspaceId, invoice, today, estimatingRateIn(transaction));
  });
}
