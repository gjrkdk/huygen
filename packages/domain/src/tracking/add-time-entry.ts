import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import {
  auditValuesOf,
  projectToBookOn,
  selectTimeEntries,
  validatedDetails,
  type TimeEntryDetails,
} from "./time-entry";

export async function addTimeEntry(database: Database, actor: Actor, input: TimeEntryDetails) {
  const details = validatedDetails(input);

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const project = await projectToBookOn(transaction, actor.workspaceId, details.projectId);
    const [added] = await transaction
      .insert(timeEntries)
      .values({ workspaceId: actor.workspaceId, userId: actor.userId, ...details, ...project })
      .returning();
    await recordAudit(transaction, actor, {
      action: "time_entry.added",
      subjectId: added!.id,
      before: null,
      after: auditValuesOf(added!),
    });
    const [entry] = await selectTimeEntries(transaction, actor.workspaceId, actor.userId, added!.id);
    return entry!;
  });
}
