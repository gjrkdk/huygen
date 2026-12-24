import { and, eq, inWorkspace, projects, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { allowWhileReadOnly } from "../identity/read-only-workspace";
import { lockChoicesAgainstRemembering } from "./choices-lock";
import { forgetImportedRecord } from "./import/forget-imported-record";
import { oneImportAtATime } from "./import/import-lock";
import { isUuid, selectProjects, type Project } from "./project";
import { ProjectInUse } from "./project-in-use";
import { ProjectNotFound } from "./project-not-found";
import { projectsInUse, removeProjects } from "./project-removal";

function auditValuesOfProject({ client, name, billingMode, rates, taskRates, memberRates, tasks }: Project) {
  return {
    clientId: client.id,
    name,
    billingMode,
    rates,
    taskRates: taskRates.map(({ task, ...rate }) => ({ taskId: task.id, ...rate })),
    memberRates: memberRates.map(({ person, ...rate }) => ({ userId: person.id, ...rate })),
    taskIds: tasks.map(({ id }) => id).sort(),
  };
}

async function lockedProject(transaction: Transaction, workspaceId: string, projectId: string) {
  const [locked] = await transaction
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)))
    .for("update");
  if (!locked) throw new ProjectNotFound();
  const [project] = await selectProjects(transaction, workspaceId, projectId);
  return project!;
}

async function refuseWhileInUse(transaction: Transaction, workspaceId: string, projectId: string) {
  const { withTime, onInvoices } = await projectsInUse(transaction, workspaceId, [projectId]);
  const use = { time: withTime.length > 0, invoices: onInvoices.length > 0 };
  if (use.time || use.invoices) throw new ProjectInUse(use);
}

export async function deleteProject(database: Database, actor: Actor, projectId: string) {
  refuseUnlessAdmin(actor, "projects");
  if (!isUuid(projectId)) throw new ProjectNotFound();
  const { workspaceId } = actor;
  await inWorkspace(database, workspaceId, async (transaction) => {
    allowWhileReadOnly(transaction);
    await oneImportAtATime(transaction, workspaceId);
    await lockChoicesAgainstRemembering(transaction, workspaceId);
    const before = await lockedProject(transaction, workspaceId, projectId);
    await refuseWhileInUse(transaction, workspaceId, projectId);
    await forgetImportedRecord(transaction, workspaceId, "project", projectId);
    await removeProjects(transaction, workspaceId, [projectId]);
    await recordAudit(transaction, actor, {
      action: "project.deleted",
      subjectId: projectId,
      before: auditValuesOfProject(before),
      after: null,
    });
  });
}
