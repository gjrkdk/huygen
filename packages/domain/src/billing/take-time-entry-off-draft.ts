import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { releaseTimeEntryAtItsValidRate } from "../tracking/invoiceable-time";
import { existingDraft, withDatesThatApply } from "./get-invoice";
import { validatedToday } from "./invoice-dates";
import { lineAuditValuesWithEntriesOf, lineWithTimeEntry, withTimeEntryTakenOff, type IdentifiedLine } from "./invoice";
import { saveInvoice } from "./invoice-store";
import { refuseUnlessAdmin } from "../identity/admins-only";

function takenOffAuditValuesOf(timeEntryId: string, line: IdentifiedLine | undefined) {
  return { timeEntryId, line: line ? lineAuditValuesWithEntriesOf(line) : null };
}

export async function takeTimeEntryOffDraft(
  database: Database,
  actor: Actor,
  invoiceId: string,
  timeEntryId: string,
  today = todayInUtc(),
) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await existingDraft(transaction, actor.workspaceId, invoiceId);
    const after = withTimeEntryTakenOff(before, timeEntryId);
    const line = lineWithTimeEntry(before, timeEntryId);
    await releaseTimeEntryAtItsValidRate(transaction, actor, timeEntryId);
    await saveInvoice(transaction, actor, after);
    await recordAudit(transaction, actor, {
      action: "invoice.time_entry_taken_off",
      subjectId: after.id,
      before: takenOffAuditValuesOf(timeEntryId, line),
      after: takenOffAuditValuesOf(timeEntryId, after.lines.find((candidate) => candidate.id === line.id)),
    });
    return withDatesThatApply(transaction, actor.workspaceId, after, today);
  });
}
