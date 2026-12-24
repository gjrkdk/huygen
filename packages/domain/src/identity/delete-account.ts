import { randomUUID } from "node:crypto";
import {
  accounts,
  and,
  asMemberUser,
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
import type { BillingPort } from "./billing-port";
import { activityProviderOfProviderId } from "./activity-connections";
import { calendarOfProviderId } from "./calendar-connections";
import type { Grant } from "./grant-revocation";
import { storedTokens } from "./provider-connection";
import { forgetActivityChoicesOf } from "../tracking/activity/activity-choices";
import { forgetHandledMomentsOf } from "../tracking/activity/activity-suggestions";
import { forgetIgnoredGapsOf } from "../tracking/activity/ignored-gaps";
import { forgetMachinesOf } from "../tracking/agent/machines";
import { forgetCalendarLinksOf } from "../tracking/calendar/calendar-links";
import { forgetCalendarChoicesOf, forgetCalendarDecisionsOf } from "../tracking/calendar/calendar-suggestions";
import { signInProviderOfProviderId } from "./social-sign-in";
import { dropConfirmationsOf } from "../confirmation/confirmation";
import { rejectInvalid } from "../invalid-input";
import { removeWorkspace, unnamedWorkspaceName } from "./delete-workspace";
import { Forbidden, type Actor } from "./identity";
import { activeMembership } from "./person";
import { cancelSubscriptions, type MembershipChange } from "./paid-members";
import { endOwnMembership } from "./team-changes";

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

export type AccountHolder = Pick<Actor, "userId" | "email" | "channel">;

interface MembershipOfAccount {
  memberId: string;
  workspaceId: string;
  workspaceName: string;
  role: Actor["role"];
  othersStay: boolean;
}

type Lock = "lock" | "read";

async function membershipsOf(transaction: Transaction, userId: string, lock: Lock): Promise<MembershipOfAccount[]> {
  const joined = await transaction
    .select({ workspaceId: members.workspaceId })
    .from(members)
    .where(and(eq(members.userId, userId), isNull(members.endedAt)));
  const memberships: MembershipOfAccount[] = [];
  for (const { workspaceId } of joined) {
    await enterWorkspace(transaction, workspaceId);
    const workspace = transaction.select({ name: workspaces.companyName }).from(workspaces).where(eq(workspaces.id, workspaceId));
    const [named] = lock === "lock" ? await workspace.for("update") : await workspace;
    const [own] = await transaction.select({ memberId: members.id, role: members.role }).from(members).where(activeMembership(workspaceId, userId));
    if (!own) continue;
    const others = await transaction
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.workspaceId, workspaceId), ne(members.userId, userId), isNull(members.endedAt)))
      .limit(1);
    memberships.push({ ...own, workspaceId, workspaceName: named?.name ?? unnamedWorkspaceName, othersStay: others.length > 0 });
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

interface Leaving {
  placeholder: string;
  now: Date;
  billing: BillingPort | null;
}

async function leaveForGood(transaction: Transaction, holder: AccountHolder, membership: MembershipOfAccount, { placeholder, now, billing }: Leaving) {
  const { workspaceId, memberId, role } = membership;
  await enterWorkspace(transaction, workspaceId);
  await endOwnMembership(transaction, { ...holder, workspaceId, role }, memberId, now, billing);
  await dropConfirmationsOf(transaction, { workspaceId, userId: holder.userId });
  await transaction
    .update(invitations)
    .set({ email: placeholder })
    .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.acceptedByUserId, holder.userId)));
}

function providerOf(providerId: string) {
  return signInProviderOfProviderId(providerId) ?? calendarOfProviderId(providerId) ?? activityProviderOfProviderId(providerId);
}

async function grantsOf(transaction: Transaction, userId: string): Promise<Grant[]> {
  const stored = await transaction
    .select({ providerId: accounts.providerId, ...storedTokens })
    .from(accounts)
    .where(eq(accounts.userId, userId))
    .for("update");
  return stored.flatMap(({ providerId, ...tokens }) => {
    const provider = providerOf(providerId);
    return provider ? [{ provider, tokens }] : [];
  });
}

async function forgetChoicesEverywhere(transaction: Transaction, userId: string) {
  const everJoined = await transaction.select({ workspaceId: members.workspaceId }).from(members).where(eq(members.userId, userId));
  for (const { workspaceId } of everJoined) {
    await enterWorkspace(transaction, workspaceId);
    await forgetActivityChoicesOf(transaction, { workspaceId, userId });
    await forgetCalendarChoicesOf(transaction, { workspaceId, userId });
  }
}

async function anonymise(transaction: Transaction, userId: string, placeholder: string, now: Date) {
  await transaction.delete(oauthConsents).where(eq(oauthConsents.userId, userId));
  await transaction.delete(oauthAccessTokens).where(eq(oauthAccessTokens.userId, userId));
  await transaction.delete(oauthRefreshTokens).where(eq(oauthRefreshTokens.userId, userId));
  await transaction.delete(oauthClients).where(eq(oauthClients.userId, userId));
  await transaction.delete(sessions).where(eq(sessions.userId, userId));
  await transaction.delete(accounts).where(eq(accounts.userId, userId));
  await forgetCalendarDecisionsOf(transaction, userId);
  await forgetCalendarLinksOf(transaction, userId);
  await forgetHandledMomentsOf(transaction, userId);
  await forgetIgnoredGapsOf(transaction, userId);
  await forgetMachinesOf(transaction, userId);
  await forgetChoicesEverywhere(transaction, userId);
  await transaction.delete(verifications).where(eq(verifications.value, userId));
  await transaction
    .update(users)
    .set({ name: "", email: placeholder, emailVerified: false, image: null, agreedToTermsAt: null, deletedAt: now })
    .where(eq(users.id, userId));
}

export function deleteAccount(
  database: Database,
  holder: AccountHolder,
  request: AccountDeletionRequest,
  { billing = null, now = new Date() }: MembershipChange = {},
): Promise<Grant[]> {
  return asMemberUser(database, holder.userId, async (transaction) => {
    const email = await emailOf(transaction, holder.userId, "lock");
    const memberships = await membershipsOf(transaction, holder.userId, "lock");
    const deletion = deletionOf(email, memberships);
    refuseWhileOwningATeam(deletion);
    refuseAnotherEmail(email, request.email);
    const placeholder = `deleted-${randomUUID()}@deleted.invalid`;
    const subscriptionsToCancel = [];
    for (const { id } of deletion.deletedWorkspaces) {
      await enterWorkspace(transaction, id);
      subscriptionsToCancel.push(await removeWorkspace(transaction, id));
    }
    for (const membership of memberships.filter(({ role }) => role !== "owner")) {
      await leaveForGood(transaction, holder, membership, { placeholder, now, billing });
    }
    const grants = await grantsOf(transaction, holder.userId);
    await anonymise(transaction, holder.userId, placeholder, now);
    await cancelSubscriptions(billing, subscriptionsToCancel);
    return grants;
  });
}
