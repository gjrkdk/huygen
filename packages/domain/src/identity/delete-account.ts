import { randomUUID } from "node:crypto";
import {
  accounts,
  and,
  asMemberUser,
  confirmations,
  enterWorkspace,
  eq,
  invitations,
  isNull,
  members,
  ne,
  oauthAccessTokens,
  oauthClients,
  oauthConsents,
  oauthRefreshTokens,
  sessions,
  users,
  verifications,
  workspaces,
  type Database,
  type Transaction,
} from "@huygen/db";
import { rejectInvalid } from "../invalid-input";
import { removeWorkspace, unnamedWorkspaceName } from "./delete-workspace";
import { Forbidden, type Actor } from "./identity";
import { leave } from "./team-changes";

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

interface MembershipOfAccount {
  memberId: string;
  workspaceId: string;
  workspaceName: string;
  role: Actor["role"];
  othersStay: boolean;
}

type Lock = "lock" | "read";

async function membershipsOf(transaction: Transaction, userId: string, lock: Lock): Promise<MembershipOfAccount[]> {
  const own = await transaction
    .select({ memberId: members.id, workspaceId: members.workspaceId, role: members.role })
    .from(members)
    .where(and(eq(members.userId, userId), isNull(members.endedAt)));
  const memberships: MembershipOfAccount[] = [];
  for (const { memberId, workspaceId, role } of own) {
    await enterWorkspace(transaction, workspaceId);
    const workspace = transaction.select({ name: workspaces.companyName }).from(workspaces).where(eq(workspaces.id, workspaceId));
    const [named] = lock === "lock" ? await workspace.for("update") : await workspace;
    const others = await transaction
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.workspaceId, workspaceId), ne(members.userId, userId), isNull(members.endedAt)))
      .limit(1);
    memberships.push({ memberId, workspaceId, workspaceName: named?.name ?? unnamedWorkspaceName, role, othersStay: others.length > 0 });
  }
  return memberships.sort((a, b) => a.workspaceName.localeCompare(b.workspaceName));
}

async function emailOf(transaction: Transaction, userId: string, lock: Lock) {
  const user = transaction.select({ email: users.email }).from(users).where(eq(users.id, userId));
  const [found] = lock === "lock" ? await user.for("update") : await user;
  return found!.email;
}

function deletionOf(email: string, memberships: MembershipOfAccount[]): AccountDeletion {
  const owned = memberships.filter(({ role }) => role === "owner");
  const shown = ({ workspaceId, workspaceName }: MembershipOfAccount) => ({ id: workspaceId, name: workspaceName });
  return {
    email,
    deletedWorkspaces: owned.filter(({ othersStay }) => !othersStay).map(shown),
    blockingWorkspaces: owned.filter(({ othersStay }) => othersStay).map(shown),
  };
}

export function previewAccountDeletion(database: Database, userId: string): Promise<AccountDeletion> {
  return asMemberUser(database, userId, async (transaction) =>
    deletionOf(await emailOf(transaction, userId, "read"), await membershipsOf(transaction, userId, "read")),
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

async function leaveForGood(transaction: Transaction, account: Account, membership: MembershipOfAccount, placeholder: string, now: Date) {
  const { workspaceId, memberId, role } = membership;
  await enterWorkspace(transaction, workspaceId);
  await leave(transaction, { ...account, workspaceId, role }, memberId, now);
  await transaction.delete(confirmations).where(and(eq(confirmations.workspaceId, workspaceId), eq(confirmations.userId, account.userId)));
  await transaction
    .update(invitations)
    .set({ email: placeholder })
    .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.acceptedByUserId, account.userId)));
}

async function anonymise(transaction: Transaction, userId: string, placeholder: string, now: Date) {
  await transaction.delete(oauthConsents).where(eq(oauthConsents.userId, userId));
  await transaction.delete(oauthAccessTokens).where(eq(oauthAccessTokens.userId, userId));
  await transaction.delete(oauthRefreshTokens).where(eq(oauthRefreshTokens.userId, userId));
  await transaction.delete(oauthClients).where(eq(oauthClients.userId, userId));
  await transaction.delete(sessions).where(eq(sessions.userId, userId));
  await transaction.delete(accounts).where(eq(accounts.userId, userId));
  await transaction.delete(verifications).where(eq(verifications.value, userId));
  await transaction
    .update(users)
    .set({ name: "", email: placeholder, emailVerified: false, image: null, agreedToTermsAt: null, deletedAt: now })
    .where(eq(users.id, userId));
}

export function deleteAccount(database: Database, account: Account, request: AccountDeletionRequest, now = new Date()) {
  return asMemberUser(database, account.userId, async (transaction) => {
    const email = await emailOf(transaction, account.userId, "lock");
    const memberships = await membershipsOf(transaction, account.userId, "lock");
    const deletion = deletionOf(email, memberships);
    refuseWhileOwningATeam(deletion);
    refuseAnotherEmail(email, request.email);
    const placeholder = `deleted-${randomUUID()}@deleted.invalid`;
    for (const { id } of deletion.deletedWorkspaces) {
      await enterWorkspace(transaction, id);
      await removeWorkspace(transaction, id);
    }
    for (const membership of memberships.filter(({ role }) => role !== "owner")) {
      await leaveForGood(transaction, account, membership, placeholder, now);
    }
    await anonymise(transaction, account.userId, placeholder, now);
  });
}
