import {
  and,
  asc,
  billingModes,
  eq,
  inWorkspace,
  members,
  projects,
  timeEntries,
  type BillingMode,
  type Database,
  type Transaction,
} from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { isUuid, selectProjects } from "./project";
import { ProjectNotFound } from "./project-not-found";
import { rateOfEntry, selectRatesOfProject } from "./project-rate";
import { giveEntriesTheRate, notInvoiced } from "./time-entry";

export interface BillingModeChange {
  billingMode: BillingMode;
}

export async function changeProjectBillingMode(database: Database, actor: Actor, projectId: string, { billingMode }: BillingModeChange) {
  refuseUnlessAdmin(actor, "projects");
  rejectInvalid<keyof BillingModeChange>({
    billingMode: billingModes.includes(billingMode) ? undefined : "Choose to bill at the project rate or by person.",
  });
  if (!isUuid(projectId)) throw new ProjectNotFound();
  const { workspaceId } = actor;

  return inWorkspace(database, workspaceId, async (transaction) => {
    await lockMembersAgainstNewRates(transaction, workspaceId);
    const before = await lockedBillingMode(transaction, workspaceId, projectId);
    if (before !== billingMode) {
      await transaction
        .update(projects)
        .set({ billingMode })
        .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)));
      const entriesWithNewRate = await rerateUnbilledTime(transaction, actor, projectId, before);
      await recordAudit(transaction, actor, {
        action: "project.billing_mode_changed",
        subjectId: projectId,
        before: { billingMode: before },
        after: { billingMode, entriesWithNewRate },
      });
    }
    const [changed] = await selectProjects(transaction, workspaceId, projectId);
    return changed!;
  });
}

async function lockMembersAgainstNewRates(transaction: Transaction, workspaceId: string) {
  await transaction
    .select({ userId: members.userId })
    .from(members)
    .where(eq(members.workspaceId, workspaceId))
    .orderBy(asc(members.userId))
    .for("share");
}

async function lockedBillingMode(transaction: Transaction, workspaceId: string, projectId: string) {
  const [project] = await transaction
    .select({ billingMode: projects.billingMode })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)))
    .for("update");
  if (!project) throw new ProjectNotFound();
  return project.billingMode;
}

async function rerateUnbilledTime(transaction: Transaction, actor: Actor, projectId: string, previousMode: BillingMode) {
  const rates = (await selectRatesOfProject(transaction, actor.workspaceId, projectId))!;
  const uninvoiced = await transaction
    .select()
    .from(timeEntries)
    .where(and(eq(timeEntries.workspaceId, actor.workspaceId), eq(timeEntries.projectId, projectId), notInvoiced))
    .orderBy(asc(timeEntries.date), asc(timeEntries.createdAt))
    .for("update");
  const changed = [];
  for (const entry of uninvoiced) {
    const rate = rateOfEntry(rates, entry);
    if (rate.by !== rateOfEntry(rates, entry, previousMode).by) {
      changed.push(...(await giveEntriesTheRate(transaction, actor, [entry], rate.hourlyRate)));
    }
  }
  return changed;
}
