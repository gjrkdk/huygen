import { and, eq, inWorkspace, invoices, type Database } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import { recordAudit } from "../audit/record-audit";
import { isCalendarDate } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { existingDraft, withDatesThatApply } from "./get-invoice";
import { validatedToday } from "./invoice-dates";
import { refuseUnlessAdmin } from "../identity/admins-only";

export interface DraftInvoiceChange {
  invoiceDate?: string | null | undefined;
  dueDate?: string | null | undefined;
  includesTimeSpecification?: boolean | undefined;
  includesPeople?: boolean | undefined;
}

function isChosenDate(date: string | null | undefined) {
  return date === undefined || date === null || isCalendarDate(date);
}

function validated(change: DraftInvoiceChange) {
  rejectInvalid<keyof DraftInvoiceChange>({
    invoiceDate: isChosenDate(change.invoiceDate)
      ? undefined
      : "Enter the invoice date, such as 2026-12-01, or leave it empty for the day you finalise.",
    dueDate: isChosenDate(change.dueDate)
      ? undefined
      : "Enter the due date, such as 2026-12-31, or leave it empty to follow the payment term.",
  });
  return change;
}

function auditValuesOfDraftChange({ invoiceDate, dueDate, includesTimeSpecification, includesPeople }: Required<DraftInvoiceChange>) {
  return { invoiceDate, dueDate, includesTimeSpecification, includesPeople };
}

export async function changeDraftInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  input: DraftInvoiceChange,
  today = todayInUtc(),
) {
  refuseUnlessAdmin(actor, "invoices");
  const change = validated(input);
  validatedToday(today);

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await existingDraft(transaction, actor.workspaceId, invoiceId);
    const after = {
      invoiceDate: change.invoiceDate === undefined ? before.invoiceDate : change.invoiceDate,
      dueDate: change.dueDate === undefined ? before.dueDate : change.dueDate,
      includesTimeSpecification: change.includesTimeSpecification ?? before.includesTimeSpecification,
      includesPeople: change.includesPeople ?? before.includesPeople,
    };
    if (Object.entries(after).every(([field, value]) => before[field as keyof typeof after] === value)) {
      return withDatesThatApply(transaction, actor.workspaceId, before, today);
    }
    await transaction
      .update(invoices)
      .set(after)
      .where(and(eq(invoices.workspaceId, actor.workspaceId), eq(invoices.id, before.id)));
    await recordAudit(transaction, actor, {
      action: "invoice.draft_changed",
      subjectId: before.id,
      before: auditValuesOfDraftChange(before),
      after: auditValuesOfDraftChange(after),
    });
    return withDatesThatApply(transaction, actor.workspaceId, { ...before, ...after }, today);
  });
}
