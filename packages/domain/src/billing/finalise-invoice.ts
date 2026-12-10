import { createHash } from "node:crypto";
import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { existingDraft } from "./get-invoice";
import { documentOf, type RenderInvoicePdf } from "./get-invoice-document";
import { validatedToday } from "./invoice-dates";
import { nextInvoiceNumber } from "./invoice-numbering";
import { storeFinalisedInvoice, storeInvoicePdf } from "./invoice-store";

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
    const fixed = { number, ...dated.datesThatApply };
    await storeFinalisedInvoice(transaction, workspaceId, draft.id, fixed);
    const finalised = { ...dated, status: "finalised", ...fixed } as const;
    const content = await render({ invoice: finalised, seller, client });
    const sha256 = createHash("sha256").update(content).digest("hex");
    await storeInvoicePdf(transaction, workspaceId, draft.id, { content, sha256 });
    await recordAudit(transaction, actor, {
      action: "invoice.finalised",
      subjectId: draft.id,
      before: { status: draft.status, number: draft.number, invoiceDate: draft.invoiceDate, dueDate: draft.dueDate },
      after: { status: finalised.status, ...fixed, pdfSha256: sha256 },
    });
    return finalised;
  });
}
