import { eq, inWorkspace, members, workspaces, type Database, type InvitableRole, type Transaction } from "@huygen/db";
import { allowWhileReadOnly } from "./read-only-workspace";
import { recordAudit } from "../audit/record-audit";
import { stopRunningTimer, waitForOtherTimerActionsOfMember } from "../tracking/running-timer";
import type { BillingPort } from "./billing-port";
import { revokeAppsOf } from "./connected-apps";
import { Forbidden, type Actor } from "./identity";
import { followPaidMembers, type MembershipChange } from "./paid-members";
import { activeMembership, MemberNotFound } from "./person";
import { refuseUnlessAdmin } from "./admins-only";
import { validatedRole } from "./roles";

const ownerStays = "The owner cannot leave. Hand the ownership to an admin first.";

const ownerHandsOver = "Only the owner hands the ownership to an admin.";

async function membershipOf(transaction: Transaction, workspaceId: string, userId: string) {
  const [membership] = await transaction
    .select({ id: members.id, userId: members.userId, role: members.role })
    .from(members)
    .where(activeMembership(workspaceId, userId));
  if (!membership) throw new MemberNotFound();
  return membership;
}

async function lockedTeamOf(transaction: Transaction, actor: Actor) {
  await transaction.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, actor.workspaceId)).for("update");
  return membershipOf(transaction, actor.workspaceId, actor.userId);
}

async function endMembership(transaction: Transaction, actor: Actor, userId: string, endedAt: Date) {
  const member = { workspaceId: actor.workspaceId, userId };
  await waitForOtherTimerActionsOfMember(transaction, member);
  await stopRunningTimer(transaction, actor, endedAt, member);
  await revokeAppsOf(transaction, actor, member);
  await transaction.update(members).set({ endedAt }).where(activeMembership(actor.workspaceId, userId));
}

export async function removeMember(database: Database, actor: Actor, userId: string, { billing = null, now = new Date() }: MembershipChange = {}) {
  refuseUnlessAdmin(actor, "team");
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    allowWhileReadOnly(transaction);
    const own = await lockedTeamOf(transaction, actor);
    refuseUnlessAdmin(own, "team");
    const removed = await membershipOf(transaction, actor.workspaceId, userId);
    if (userId === actor.userId) throw new Forbidden("Leave the workspace instead of removing yourself.");
    if (removed.role === "owner") throw new Forbidden("The owner cannot be removed. The owner hands the ownership to an admin first.");
    if (removed.role === "admin" && own.role !== "owner") throw new Forbidden("Only the owner removes admins.");
    await endMembership(transaction, actor, userId, now);
    await recordAudit(transaction, actor, {
      action: "workspace.member_removed",
      subjectId: removed.id,
      before: { userId, role: removed.role },
      after: null,
    });
    await followPaidMembers(transaction, actor.workspaceId, billing);
  });
}

export async function leaveWorkspace(database: Database, actor: Actor, { billing = null, now = new Date() }: MembershipChange = {}) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const leaving = await lockedTeamOf(transaction, actor);
    if (leaving.role === "owner") throw new Forbidden(ownerStays);
    await endOwnMembership(transaction, { ...actor, role: leaving.role }, leaving.id, now, billing);
  });
}

export async function endOwnMembership(transaction: Transaction, actor: Actor, memberId: string, now: Date, billing: BillingPort | null) {
  allowWhileReadOnly(transaction);
  await endMembership(transaction, actor, actor.userId, now);
  await recordAudit(transaction, actor, {
    action: "workspace.member_left",
    subjectId: memberId,
    before: { userId: actor.userId, role: actor.role },
    after: null,
  });
  await followPaidMembers(transaction, actor.workspaceId, billing);
}

export async function changeRole(database: Database, actor: Actor, userId: string, role: InvitableRole) {
  const newRole = validatedRole(role);
  const onlyTheOwner = "Only the owner changes roles.";
  if (actor.role !== "owner") throw new Forbidden(onlyTheOwner);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    if ((await lockedTeamOf(transaction, actor)).role !== "owner") throw new Forbidden(onlyTheOwner);
    const changing = await membershipOf(transaction, actor.workspaceId, userId);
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
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const owner = await lockedTeamOf(transaction, actor);
    if (owner.role !== "owner") throw new Forbidden(ownerHandsOver);
    const next = await membershipOf(transaction, actor.workspaceId, userId);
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
