import { and, eq, inWorkspace, isNull, members, workspaces, type Database, type InvitableRole, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { stopRunningTimer, waitForOtherTimerActionsOfMember } from "../tracking/running-timer";
import { revokeAppsOf } from "./connected-apps";
import { Forbidden, type Actor } from "./identity";
import { refuseUnlessAdmin } from "./admins-only";
import { validatedRole } from "./invitations";

export class MemberNotFound extends Error {
  constructor() {
    super("This person is not a member of the workspace.");
  }
}

function activeMembership(workspaceId: string, userId: string) {
  return and(eq(members.workspaceId, workspaceId), eq(members.userId, userId), isNull(members.endedAt));
}

async function lockedMembership(transaction: Transaction, workspaceId: string, userId: string) {
  await transaction.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
  const [membership] = await transaction
    .select({ id: members.id, userId: members.userId, role: members.role })
    .from(members)
    .where(activeMembership(workspaceId, userId));
  if (!membership) throw new MemberNotFound();
  return membership;
}

async function endMembership(transaction: Transaction, actor: Actor, userId: string, endedAt: Date) {
  const member = { workspaceId: actor.workspaceId, userId };
  await waitForOtherTimerActionsOfMember(transaction, member);
  await stopRunningTimer(transaction, actor, endedAt, member);
  await revokeAppsOf(transaction, actor, member);
  await transaction.update(members).set({ endedAt }).where(activeMembership(actor.workspaceId, userId));
}

export async function removeMember(database: Database, actor: Actor, userId: string, now = new Date()) {
  refuseUnlessAdmin(actor, "team");
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const removed = await lockedMembership(transaction, actor.workspaceId, userId);
    if (removed.role === "owner") throw new Forbidden("The owner cannot be removed. The owner hands the ownership to an admin first.");
    if (removed.role === "admin" && actor.role !== "owner") throw new Forbidden("Only the owner removes admins.");
    await endMembership(transaction, actor, userId, now);
    await recordAudit(transaction, actor, {
      action: "workspace.member_removed",
      subjectId: removed.id,
      before: { userId, role: removed.role },
      after: null,
    });
  });
}

export async function leaveWorkspace(database: Database, actor: Actor, now = new Date()) {
  if (actor.role === "owner") throw new Forbidden("The owner cannot leave. Hand the ownership to an admin first.");
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const leaving = await lockedMembership(transaction, actor.workspaceId, actor.userId);
    if (leaving.role === "owner") throw new Forbidden("The owner cannot leave. Hand the ownership to an admin first.");
    await endMembership(transaction, actor, actor.userId, now);
    await recordAudit(transaction, actor, {
      action: "workspace.member_left",
      subjectId: leaving.id,
      before: { userId: actor.userId, role: leaving.role },
      after: null,
    });
  });
}

export async function changeRole(database: Database, actor: Actor, userId: string, role: InvitableRole) {
  const newRole = validatedRole(role);
  if (actor.role !== "owner") throw new Forbidden("Only the owner changes roles.");
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const changing = await lockedMembership(transaction, actor.workspaceId, userId);
    if (changing.role === "owner") throw new Forbidden("The owner's role changes only by handing the ownership to an admin.");
    if (changing.role === newRole) return;
    await transaction.update(members).set({ role: newRole }).where(activeMembership(actor.workspaceId, userId));
    await recordAudit(transaction, actor, {
      action: "workspace.role_changed",
      subjectId: changing.id,
      before: { userId, role: changing.role },
      after: { userId, role: newRole },
    });
  });
}

export async function transferOwnership(database: Database, actor: Actor, userId: string) {
  if (actor.role !== "owner") throw new Forbidden("Only the owner hands the ownership to an admin.");
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const owner = await lockedMembership(transaction, actor.workspaceId, actor.userId);
    if (owner.role !== "owner") throw new Forbidden("Only the owner hands the ownership to an admin.");
    const next = await lockedMembership(transaction, actor.workspaceId, userId);
    if (next.role !== "admin") throw new Forbidden("Hand the ownership to an admin. Make this member an admin first.");
    await transaction.update(members).set({ role: "admin" }).where(activeMembership(actor.workspaceId, actor.userId));
    await transaction.update(members).set({ role: "owner" }).where(activeMembership(actor.workspaceId, userId));
    await recordAudit(transaction, actor, {
      action: "workspace.ownership_transferred",
      subjectId: actor.workspaceId,
      before: { ownerUserId: actor.userId },
      after: { ownerUserId: userId },
    });
  });
}
