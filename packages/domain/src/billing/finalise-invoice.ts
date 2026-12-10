import { createHash } from "node:crypto";
import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { existingDraft } from "./get-invoice";
import { finalised } from "./invoice";
import { validatedToday } from "./invoice-dates";
import { documentOf, type RenderInvoicePdf } from "./invoice-document";
import { takeNextInvoiceNumber } from "./invoice-numbering";
import { saveFinalisedInvoice } from "./invoice-store";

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
    const number = await takeNextInvoiceNumber(transaction, workspaceId, dated.datesThatApply.invoiceDate);
    const invoice = finalised(dated, number, dated.datesThatApply);
    const content = await render({ invoice, seller, client });
    const sha256 = createHash("sha256").update(content).digest("hex");
    await saveFinalisedInvoice(transaction, workspaceId, invoice, { content, sha256 });
    await recordAudit(transaction, actor, {
      action: "invoice.finalised",
      subjectId: invoice.id,
      before: { status: draft.status, number: draft.number, invoiceDate: draft.invoiceDate, dueDate: draft.dueDate },
      after: {
        status: invoice.status,
        number: invoice.number,
        invoiceDate: invoice.invoiceDate,
        dueDate: invoice.dueDate,
        pdfSha256: sha256,
      },
    });
    return invoice;
  });
}
