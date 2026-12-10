import { createHash } from "node:crypto";
import { and, eq, inWorkspace, invoicePdfs, invoices, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { existingDraft } from "./get-invoice";
import { documentOf, type RenderInvoicePdf } from "./get-invoice-document";
import { validatedToday } from "./invoice-dates";
import { nextInvoiceNumber } from "./invoice-numbering";

export function finaliseInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  render: RenderInvoicePdf,
  today = todayInUtc(),
) {
  validatedToday(today);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const draft = await existingDraft(transaction, workspaceId, invoiceId);
    const { invoice: dated, seller, client } = await documentOf(transaction, workspaceId, draft, today);
    const number = await nextInvoiceNumber(transaction, workspaceId, dated.datesThatApply.invoiceDate);
    const fixed = { status: "finalised", number, ...dated.datesThatApply } as const;
    await transaction
      .update(invoices)
      .set(fixed)
      .where(and(eq(invoices.workspaceId, workspaceId), eq(invoices.id, draft.id)));
    const finalised = { ...dated, ...fixed };
    const content = await render({ invoice: finalised, seller, client });
    const sha256 = createHash("sha256").update(content).digest("hex");
    await transaction.insert(invoicePdfs).values({ workspaceId, invoiceId: draft.id, content, sha256 });
    await recordAudit(transaction, actor, {
      action: "invoice.finalised",
      subjectId: draft.id,
      before: { status: draft.status, number: draft.number, invoiceDate: draft.invoiceDate, dueDate: draft.dueDate },
      after: { ...fixed, pdfSha256: sha256 },
    });
    return finalised;
  });
}
