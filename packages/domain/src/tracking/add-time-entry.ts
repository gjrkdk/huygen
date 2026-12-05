import { and, eq, inWorkspace, projects, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { InvalidTimeEntry } from "./invalid-time-entry";
import { isUuid } from "./project";
import { auditValuesOf, selectTimeEntries, validatedDetails, type TimeEntryDetails } from "./time-entry";

export interface NewTimeEntry extends TimeEntryDetails {
  projectId: string;
}

export async function addTimeEntry(database: Database, actor: Actor, input: NewTimeEntry) {
  const details = validatedDetails(input);
  const noProject = new InvalidTimeEntry("A time entry needs a project.");
  if (!isUuid(input.projectId)) throw noProject;

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [project] = await transaction
      .select({ id: projects.id, amount: projects.hourlyRateAmount, currency: projects.hourlyRateCurrency })
      .from(projects)
      .where(and(eq(projects.workspaceId, actor.workspaceId), eq(projects.id, input.projectId)));
    if (!project) throw noProject;
    const [added] = await transaction
      .insert(timeEntries)
      .values({
        workspaceId: actor.workspaceId,
        userId: actor.userId,
        projectId: project.id,
        ...details,
        hourlyRateAmount: project.amount,
        hourlyRateCurrency: project.currency,
      })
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
