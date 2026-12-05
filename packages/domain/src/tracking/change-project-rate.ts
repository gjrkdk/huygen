import { and, eq, inWorkspace, projects, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { ProjectNotFound } from "./project-not-found";
import { isUuid, selectProjects, validatedHourlyRate, type Money } from "./project";

export async function changeProjectRate(database: Database, actor: Actor, projectId: string, rate: Money) {
  const hourlyRate = validatedHourlyRate(rate);
  if (!isUuid(projectId)) throw new ProjectNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const changed = await transaction
      .update(projects)
      .set({ hourlyRateAmount: hourlyRate.amount, hourlyRateCurrency: hourlyRate.currency })
      .where(and(eq(projects.workspaceId, actor.workspaceId), eq(projects.id, projectId)))
      .returning({ id: projects.id });
    if (changed.length === 0) throw new ProjectNotFound();
    const [project] = await selectProjects(transaction, actor.workspaceId, projectId);
    return project!;
  });
}
