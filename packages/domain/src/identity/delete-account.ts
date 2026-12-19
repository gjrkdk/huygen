import { randomUUID } from "node:crypto";
import {
  accounts,
  and,
  asMemberUser,
  confirmations,
  enterWorkspace,
  eq,
  isNull,
  members,
  ne,
  oauthAccessTokens,
  oauthConsents,
  oauthRefreshTokens,
  sessions,
  users,
  verifications,
  workspaces,
  type Database,
  type Transaction,
} from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { rejectInvalid } from "../invalid-input";
import { removeWorkspace, unnamedWorkspaceName } from "./delete-workspace";
import { Forbidden, type Actor } from "./identity";
import { endMembership } from "./team-changes";

export interface AccountDeletionRequest {
  email: string;
}

export interface WorkspaceOfAccount {
  id: string;
  name: string;
}

export interface AccountDeletion {
  email: string;
  deletedWorkspaces: WorkspaceOfAccount[];
  blockingWorkspaces: WorkspaceOfAccount[];
}

export type Account = Pick<Actor, "userId" | "email" | "channel">;

interface Membership extends WorkspaceOfAccount {
  memberId: string;
  role: Actor["role"];
  othersStay: boolean;
}

async function membershipsOf(transaction: Transaction, userId: string): Promise<Membership[]> {
  const own = await transaction
    .select({ memberId: members.id, workspaceId: members.workspaceId, role: members.role })
    .from(members)
    .where(and(eq(members.userId, userId), isNull(members.endedAt)));
  const memberships: Membership[] = [];
  for (const { memberId, workspaceId, role } of own) {
    await enterWorkspace(transaction, workspaceId);
    const [workspace] = await transaction
      .select({ name: workspaces.companyName })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    const others = await transaction
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.workspaceId, workspaceId), ne(members.userId, userId), isNull(members.endedAt)))
      .limit(1);
    memberships.push({ memberId, id: workspaceId, name: workspace?.name ?? unnamedWorkspaceName, role, othersStay: others.length > 0 });
  }
  return memberships.sort((a, b) => a.name.localeCompare(b.name));
}

async function lockedEmailOf(transaction: Transaction, userId: string) {
  const [user] = await transaction.select({ email: users.email }).from(users).where(eq(users.id, userId)).for("update");
  return user!.email;
}

function deletionOf(email: string, memberships: Membership[]): AccountDeletion {
  const owned = memberships.filter(({ role }) => role === "owner");
  const named = ({ id, name }: Membership) => ({ id, name });
  return {
    email,
    deletedWorkspaces: owned.filter(({ othersStay }) => !othersStay).map(named),
    blockingWorkspaces: owned.filter(({ othersStay }) => othersStay).map(named),
  };
}

export function previewAccountDeletion(database: Database, userId: string): Promise<AccountDeletion> {
  return asMemberUser(database, userId, async (transaction) =>
    deletionOf(await lockedEmailOf(transaction, userId), await membershipsOf(transaction, userId)),
  );
}

function refuseWhileOwningATeam({ blockingWorkspaces }: AccountDeletion) {
  const [blocking] = blockingWorkspaces;
  if (blocking) {
    throw new Forbidden(
      `You own ${blocking.name}, which has other members. Hand the ownership to an admin or delete that workspace first.`,
    );
  }
}

function refuseAnotherEmail(email: string, typed: string) {
  rejectInvalid<keyof AccountDeletionRequest>({
    email: typed.trim().toLowerCase() === email.toLowerCase() ? undefined : `Type your email address, ${email}, to delete your account.`,
  });
}

async function leave(transaction: Transaction, account: Account, membership: Membership, now: Date) {
  const actor = { ...account, workspaceId: membership.id, role: membership.role };
  await enterWorkspace(transaction, membership.id);
  await endMembership(transaction, actor, account.userId, now);
  await transaction.delete(confirmations).where(and(eq(confirmations.workspaceId, membership.id), eq(confirmations.userId, account.userId)));
  await recordAudit(transaction, actor, {
    action: "workspace.member_left",
    subjectId: membership.memberId,
    before: { userId: account.userId, role: membership.role },
    after: null,
  });
}

async function anonymise(transaction: Transaction, userId: string, now: Date) {
  await transaction.delete(oauthConsents).where(eq(oauthConsents.userId, userId));
  await transaction.delete(oauthAccessTokens).where(eq(oauthAccessTokens.userId, userId));
  await transaction.delete(oauthRefreshTokens).where(eq(oauthRefreshTokens.userId, userId));
  await transaction.delete(sessions).where(eq(sessions.userId, userId));
  await transaction.delete(accounts).where(eq(accounts.userId, userId));
  await transaction.delete(verifications).where(eq(verifications.value, userId));
  await transaction
    .update(users)
    .set({ name: "", email: `deleted-${randomUUID()}@deleted.invalid`, emailVerified: false, image: null, agreedToTermsAt: null, deletedAt: now })
    .where(eq(users.id, userId));
}

export function deleteAccount(database: Database, account: Account, request: AccountDeletionRequest, now = new Date()) {
  return asMemberUser(database, account.userId, async (transaction) => {
    const email = await lockedEmailOf(transaction, account.userId);
    const memberships = await membershipsOf(transaction, account.userId);
    const deletion = deletionOf(email, memberships);
    refuseWhileOwningATeam(deletion);
    refuseAnotherEmail(email, request.email);
    for (const { id } of deletion.deletedWorkspaces) {
      await enterWorkspace(transaction, id);
      await removeWorkspace(transaction, id);
    }
    for (const membership of memberships.filter(({ role }) => role !== "owner")) await leave(transaction, account, membership, now);
    await anonymise(transaction, account.userId, now);
  });
}
