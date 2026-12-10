import { inWorkspace, type Database } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { existingInvoice } from "./get-invoice";
import { documentOf, type RenderInvoicePdf } from "./get-invoice-document";
import { validatedToday } from "./invoice-dates";
import { loadInvoicePdf } from "./invoice-store";

export function getInvoicePdf(
  database: Database,
  actor: Actor,
  invoiceId: string,
  render: RenderInvoicePdf,
  today = todayInUtc(),
) {
  validatedToday(today);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, workspaceId, invoiceId);
    const content =
      invoice.status === "draft"
        ? await render(await documentOf(transaction, workspaceId, invoice, today))
        : await loadInvoicePdf(transaction, workspaceId, invoice.id);
    return { invoice: { status: invoice.status, number: invoice.number, period: invoice.period }, content };
  });
}
