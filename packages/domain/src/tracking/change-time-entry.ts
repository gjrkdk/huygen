import { and, eq, inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { isUuid } from "./project";
import { auditValuesOf, selectTimeEntries, validatedDetails, type TimeEntryDetails } from "./time-entry";
import { TimeEntryNotFound } from "./time-entry-not-found";

export async function changeTimeEntry(database: Database, actor: Actor, entryId: string, input: TimeEntryDetails) {
  const details = validatedDetails(input);
  if (!isUuid(entryId)) throw new TimeEntryNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const ofActor = and(
      eq(timeEntries.workspaceId, actor.workspaceId),
      eq(timeEntries.userId, actor.userId),
      eq(timeEntries.id, entryId),
    );
    const [before] = await transaction.select().from(timeEntries).where(ofActor).for("update");
    if (!before) throw new TimeEntryNotFound();
    const [after] = await transaction.update(timeEntries).set(details).where(ofActor).returning();
    await recordAudit(transaction, actor, {
      action: "time_entry.changed",
      subjectId: entryId,
      before: auditValuesOf(before),
      after: auditValuesOf(after!),
    });
    const [entry] = await selectTimeEntries(transaction, actor.workspaceId, actor.userId, entryId);
    return entry!;
  });
}
