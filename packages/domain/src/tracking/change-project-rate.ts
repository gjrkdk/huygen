import { and, eq, inWorkspace, projects, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { ProjectNotFound } from "./project-not-found";
import { hourlyRateProblem, isUuid, selectProjects, type Money } from "./project";

export async function changeProjectRate(database: Database, actor: Actor, projectId: string, rate: Money) {
  rejectInvalid({ hourlyRate: hourlyRateProblem(rate) });
  if (!isUuid(projectId)) throw new ProjectNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const changed = await transaction
      .update(projects)
      .set({ hourlyRateAmount: rate.amount, hourlyRateCurrency: rate.currency })
      .where(and(eq(projects.workspaceId, actor.workspaceId), eq(projects.id, projectId)))
      .returning({ id: projects.id });
    if (changed.length === 0) throw new ProjectNotFound();
    const [project] = await selectProjects(transaction, actor.workspaceId, projectId);
    return project!;
  });
}
