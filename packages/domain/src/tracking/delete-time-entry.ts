import { inWorkspace, timeEntries, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { claimedConfirmation, issueConfirmation } from "../confirmation/confirmation";
import type { Actor } from "../identity/identity";
import { isUuid } from "./project";
import { auditValuesOf, shownEntryInReach, entryInReachOf, lockedEditableEntry } from "./time-entry";
import { TimeEntryNotFound } from "./time-entry-not-found";

type EntryRow = typeof timeEntries.$inferSelect;

const action = "delete_time_entry";

async function removeEntry(transaction: Transaction, actor: Actor, before: EntryRow) {
  await transaction.delete(timeEntries).where(entryInReachOf(actor, before.id));
  await recordAudit(transaction, actor, {
    action: "time_entry.deleted",
    subjectId: before.id,
    before: auditValuesOf(before),
    after: null,
  });
}

export async function deleteTimeEntry(database: Database, actor: Actor, entryId: string) {
  if (!isUuid(entryId)) throw new TimeEntryNotFound();

  await inWorkspace(database, actor.workspaceId, async (transaction) => {
    await removeEntry(transaction, actor, await lockedEditableEntry(transaction, entryInReachOf(actor, entryId)));
  });
}

export async function previewTimeEntryDeletion(database: Database, actor: Actor, entryId: string) {
  if (!isUuid(entryId)) throw new TimeEntryNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const entry = await lockedEditableEntry(transaction, entryInReachOf(actor, entryId));
    const confirmation = await issueConfirmation(transaction, actor, { action, subjectId: entryId, preview: auditValuesOf(entry) });
    return { timeEntry: await shownEntryInReach(transaction, actor, entryId), confirmation };
  });
}

export async function deleteConfirmedTimeEntry(database: Database, actor: Actor, entryId: string, code: string) {
  if (!isUuid(entryId)) throw new TimeEntryNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const confirmation = await claimedConfirmation(transaction, actor, { action, subjectId: entryId, code });
    const before = await lockedEditableEntry(transaction, entryInReachOf(actor, entryId));
    confirmation.rejectIfChanged(auditValuesOf(before));
    const timeEntry = await shownEntryInReach(transaction, actor, entryId);
    await removeEntry(transaction, actor, before);
    return timeEntry;
  });
}
