import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { readDuration } from "../tracking/duration";
import { hourlyRateProblem, type Money } from "../tracking/project";
import { existingDraft, withDatesThatApply } from "./get-invoice";
import { validatedToday } from "./invoice-dates";
import { lineAuditValuesOf, lineOn, withLineChanged, type LineChange } from "./invoice";
import { saveInvoice } from "./invoice-store";
import { vatRateToBasisPoints } from "./vat-rate";

export interface InvoiceLineChange {
  description?: string | undefined;
  duration?: string | undefined;
  rate?: Money | undefined;
  vatRate?: string | undefined;
}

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

export async function changeDraftInvoiceLine(
  database: Database,
  actor: Actor,
  invoiceId: string,
  lineId: string,
  change: InvoiceLineChange,
  today = todayInUtc(),
) {
  const lineChange = validated(change);
  validatedToday(today);

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await existingDraft(transaction, actor.workspaceId, invoiceId);
    const after = withLineChanged(before, lineId, lineChange);
    if (after === before) return withDatesThatApply(transaction, actor.workspaceId, before, today);
    await saveInvoice(transaction, actor, after);
    await recordAudit(transaction, actor, {
      action: "invoice.line_changed",
      subjectId: after.id,
      before: lineAuditValuesOf(lineOn(before, lineId)),
      after: lineAuditValuesOf(lineOn(after, lineId)),
    });
    return withDatesThatApply(transaction, actor.workspaceId, after, today);
  });
}
