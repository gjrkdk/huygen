import { inWorkspace, type Database } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { existingInvoice } from "./get-invoice";
import { validatedToday } from "./invoice-dates";
import { documentOf, type RenderInvoicePdf } from "./invoice-document";
import { loadInvoicePdf } from "./invoice-store";
import { refuseUnlessAdmin } from "../identity/admins-only";

export function getInvoicePdf(
  database: Database,
  actor: Actor,
  invoiceId: string,
  render: RenderInvoicePdf,
  today = todayInUtc(),
) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, workspaceId, invoiceId);
    const content =
      invoice.status === "draft"
        ? await render(await documentOf(transaction, workspaceId, invoice, today))
        : await loadInvoicePdf(transaction, workspaceId, invoice.id);
    return { invoice, content };
  });
}
