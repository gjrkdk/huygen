import { and, eq, inWorkspace, invoicePdfs, type Database } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { existingInvoice } from "./get-invoice";
import { documentOf, type RenderInvoicePdf } from "./get-invoice-document";
import { validatedToday } from "./invoice-dates";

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
    const summary = { status: invoice.status, number: invoice.number, period: invoice.period };
    if (invoice.status === "draft") {
      return { invoice: summary, content: await render(await documentOf(transaction, workspaceId, invoice, today)) };
    }
    const [stored] = await transaction
      .select({ content: invoicePdfs.content })
      .from(invoicePdfs)
      .where(and(eq(invoicePdfs.workspaceId, workspaceId), eq(invoicePdfs.invoiceId, invoice.id)));
    return { invoice: summary, content: stored!.content };
  });
}
