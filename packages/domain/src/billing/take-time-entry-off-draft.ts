import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { releaseTimeEntryAtItsValidRate } from "../tracking/invoiceable-time";
import { existingDraft, withDatesThatApply } from "./get-invoice";
import { validatedToday } from "./invoice-dates";
import { entriesOf, lineAuditValuesOf, lineWithTimeEntry, withTimeEntryTakenOff, type IdentifiedLine } from "./invoice";
import { saveInvoice } from "./invoice-store";

function auditValuesOf(timeEntryId: string, line: IdentifiedLine | undefined) {
  return {
    timeEntryId,
    line: line ? { ...lineAuditValuesOf(line), timeEntryIds: entriesOf(line).map((entry) => entry.id) } : null,
  };
}

export async function takeTimeEntryOffDraft(
  database: Database,
  actor: Actor,
  invoiceId: string,
  timeEntryId: string,
  today = todayInUtc(),
) {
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
      before: auditValuesOf(timeEntryId, line),
      after: auditValuesOf(timeEntryId, after.lines.find((candidate) => candidate.id === line.id)),
    });
    return withDatesThatApply(transaction, actor.workspaceId, after, today);
  });
}
