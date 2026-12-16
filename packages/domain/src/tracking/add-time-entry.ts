import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import {
  auditValuesOf,
  personToLogFor,
  projectAndRate,
  rejectUnavailableTask,
  selectTimeEntries,
  sourceColumnsOf,
  timeInReachOf,
  validatedDetails,
  type NewTimeEntry,
} from "./time-entry";

export async function addTimeEntry(database: Database, actor: Actor, input: NewTimeEntry) {
  const details = validatedDetails(input);

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const userId = await personToLogFor(transaction, actor, input);
    const projectWithRate = await projectAndRate(transaction, actor.workspaceId, details);
    await rejectUnavailableTask(transaction, actor.workspaceId, details);
    const [added] = await transaction
      .insert(timeEntries)
      .values({ workspaceId: actor.workspaceId, userId, ...details, ...projectWithRate, ...sourceColumnsOf(actor) })
      .returning();
    await recordAudit(transaction, actor, {
      action: "time_entry.added",
      subjectId: added!.id,
      before: null,
      after: auditValuesOf(added!),
    });
    const [entry] = await selectTimeEntries(transaction, actor, { entryId: added!.id, people: timeInReachOf(actor) });
    return entry!;
  });
}
