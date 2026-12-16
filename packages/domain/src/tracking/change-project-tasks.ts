import { and, eq, inArray, inWorkspace, projects, projectTasks, tasks, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { InvalidInput } from "../invalid-input";
import { ProjectNotFound } from "./project-not-found";
import { isUuid, selectProjects } from "./project";

const notOfWorkspace = { taskIds: "Choose tasks of this workspace." };

export async function changeProjectTasks(database: Database, actor: Actor, projectId: string, taskIds: string[]) {
  refuseUnlessAdmin(actor, "projects");
  const chosen = [...new Set(taskIds)].sort();
  if (!chosen.every(isUuid)) throw new InvalidInput(notOfWorkspace);
  if (!isUuid(projectId)) throw new ProjectNotFound();
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [project] = await transaction
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.workspaceId, actor.workspaceId), eq(projects.id, projectId)))
      .for("update");
    if (!project) throw new ProjectNotFound();
    const found = chosen.length
      ? await transaction
          .select({ id: tasks.id })
          .from(tasks)
          .where(and(eq(tasks.workspaceId, actor.workspaceId), inArray(tasks.id, chosen)))
      : [];
    if (found.length !== chosen.length) throw new InvalidInput(notOfWorkspace);
    const ofProject = and(eq(projectTasks.workspaceId, actor.workspaceId), eq(projectTasks.projectId, projectId));
    const before = await transaction
      .delete(projectTasks)
      .where(ofProject)
      .returning({ taskId: projectTasks.taskId });
    if (chosen.length) {
      await transaction
        .insert(projectTasks)
        .values(chosen.map((taskId) => ({ workspaceId: actor.workspaceId, projectId, taskId })));
    }
    await recordAudit(transaction, actor, {
      action: "project.tasks_changed",
      subjectId: projectId,
      before: { taskIds: before.map(({ taskId }) => taskId).sort() },
      after: { taskIds: chosen },
    });
    const [changed] = await selectProjects(transaction, actor.workspaceId, projectId);
    return changed!;
  });
}
