import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { readDuration } from "../tracking/duration";
import { hourlyRateProblem, type Money } from "../tracking/project";
import { editableDraft, lineOn } from "./editable-draft";
import { changedLine, isSameLine, lineAuditValuesOf, type LineChange } from "./invoice";
import { loadInvoice, updateInvoiceLine, type StoredInvoiceLine } from "./invoice-store";
import { vatRateToBasisPoints } from "./vat-rate";

export interface InvoiceLineChange {
  description?: string | undefined;
  duration?: string | undefined;
  rate?: Money | undefined;
  vatRate?: string | undefined;
}

const largestAmount = 2_147_483_647;
const lineDurationLimit = { atMost: 10_000 * 60, tooLong: "A line cannot have more than 10000 hours." };

function validated(change: InvoiceLineChange): LineChange {
  const description = change.description?.trim();
  const duration = change.duration === undefined ? undefined : readDuration(change.duration, lineDurationLimit);
  const vatRate = change.vatRate === undefined ? undefined : vatRateToBasisPoints(change.vatRate);
  rejectInvalid<keyof InvoiceLineChange>({
    description: description === "" ? "Enter a description." : undefined,
    duration: duration?.problem,
    rate: change.rate && hourlyRateProblem(change.rate),
    vatRate:
      change.vatRate !== undefined && vatRate === undefined
        ? "Enter a VAT rate from 0 to 100, with at most two decimals."
        : undefined,
  });
  return {
    ...(description !== undefined && { description }),
    ...(duration?.minutes !== undefined && { minutes: duration.minutes }),
    ...(change.rate !== undefined && { rate: change.rate }),
    ...(vatRate !== undefined && { vatRate }),
  };
}

function rejectTooLarge(line: StoredInvoiceLine) {
  rejectInvalid<keyof InvoiceLineChange>({
    rate:
      line.rate.amount > largestAmount || line.amount.amount > largestAmount
        ? "The rate and hours make the amount of this line too large."
        : undefined,
  });
}

export async function changeDraftInvoiceLine(
  database: Database,
  actor: Actor,
  invoiceId: string,
  lineId: string,
  change: InvoiceLineChange,
) {
  const lineChange = validated(change);

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const invoice = await editableDraft(transaction, actor.workspaceId, invoiceId);
    const line = lineOn(invoice, lineId);
    const changed = changedLine(line, lineChange);
    if (isSameLine(line, changed)) return invoice;
    rejectTooLarge(changed);
    await updateInvoiceLine(transaction, actor.workspaceId, changed);
    await recordAudit(transaction, actor, {
      action: "invoice.line_changed",
      subjectId: invoice.id,
      before: lineAuditValuesOf(line),
      after: lineAuditValuesOf(changed),
    });
    return (await loadInvoice(transaction, actor.workspaceId, invoice.id))!;
  });
}
