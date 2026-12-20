import { randomUUID } from "node:crypto";
import {
  and,
  asc,
  asMemberUser,
  desc,
  enterWorkspace,
  eq,
  isNull,
  members,
  sessions,
  sql,
  workspaces,
  type Database,
  type Role,
  type Transaction,
} from "@huygen/db";
import { rejectInvalid } from "../invalid-input";
import { isUuid } from "../tracking/project";
import type { Actor } from "./identity";
import { dayInMilliseconds } from "../calendar-date";

export interface Membership {
  workspaceId: string;
  role: Role;
}

export interface WorkspaceOfUser {
  id: string;
  name: string | null;
  role: Role;
  current: boolean;
}

export interface NewWorkspace {
  name: string;
}

export class NotAMember extends Error {
  constructor() {
    super("You are not a member of this workspace.");
  }
}

const maxWorkspaceNameLength = 200;

export function validatedWorkspaceName({ name }: NewWorkspace) {
  const trimmed = name.trim();
  rejectInvalid<keyof NewWorkspace>({
    name:
      trimmed === ""
        ? "Enter a name for the workspace."
        : trimmed.length > maxWorkspaceNameLength
          ? `Keep the name to ${maxWorkspaceNameLength} characters.`
          : undefined,
  });
  return trimmed;
}

function membershipsOf(transaction: Transaction, userId: string): Promise<Membership[]> {
  return transaction
    .select({ workspaceId: members.workspaceId, role: members.role })
    .from(members)
    .where(and(eq(members.userId, userId), isNull(members.endedAt)))
    .orderBy(desc(members.lastUsedAt), asc(members.createdAt));
}

export function isInAnyWorkspace(database: Database, userId: string): Promise<boolean> {
  return asMemberUser(database, userId, async (transaction) => (await membershipsOf(transaction, userId)).length > 0);
}

export async function holdWorkspaceInSession(transaction: Transaction, userId: string, sessionToken: string, workspaceId: string) {
  await transaction
    .update(sessions)
    .set({ currentWorkspaceId: workspaceId })
    .where(and(eq(sessions.token, sessionToken), eq(sessions.userId, userId)));
}

export async function switchToWorkspace(transaction: Transaction, userId: string, sessionToken: string, workspaceId: string): Promise<Membership> {
  if (!isUuid(workspaceId)) throw new NotAMember();
  await enterWorkspace(transaction, workspaceId);
  const [used] = await transaction
    .update(members)
    .set({ lastUsedAt: sql`now()` })
    .where(and(eq(members.workspaceId, workspaceId), eq(members.userId, userId), isNull(members.endedAt)))
    .returning({ role: members.role });
  if (!used) throw new NotAMember();
  await holdWorkspaceInSession(transaction, userId, sessionToken, workspaceId);
  return { workspaceId, role: used.role };
}

export function lastUsedWorkspace(database: Database, userId: string, sessionToken: string): Promise<Membership | undefined> {
  return asMemberUser(database, userId, async (transaction) => {
    const [membership] = await membershipsOf(transaction, userId);
    return membership && switchToWorkspace(transaction, userId, sessionToken, membership.workspaceId);
  });
}

export function currentWorkspace(database: Database, userId: string, sessionToken: string): Promise<Membership | undefined> {
  return asMemberUser(database, userId, async (transaction) => {
    const [session] = await transaction
      .select({ workspaceId: sessions.currentWorkspaceId })
      .from(sessions)
      .where(and(eq(sessions.token, sessionToken), eq(sessions.userId, userId)));
    const memberships = await membershipsOf(transaction, userId);
    const held = memberships.find(({ workspaceId }) => workspaceId === session?.workspaceId);
    if (held || !memberships[0]) return held;
    await holdWorkspaceInSession(transaction, userId, sessionToken, memberships[0].workspaceId);
    return memberships[0];
  });
}

export async function createOwnedWorkspace(
  transaction: Transaction,
  user: { id: string; email: string },
  sessionToken: string | null,
  companyName: string | null,
  freeAccessDays: number,
): Promise<Actor> {
  const workspaceId = randomUUID();
  await enterWorkspace(transaction, workspaceId);
  const freeAccessUntil = new Date(Date.now() + freeAccessDays * dayInMilliseconds);
  await transaction.insert(workspaces).values({ id: workspaceId, companyName, invoiceEmailAddress: user.email, freeAccessUntil });
  await transaction.insert(members).values({ workspaceId, userId: user.id, role: "owner" });
  if (sessionToken) await holdWorkspaceInSession(transaction, user.id, sessionToken, workspaceId);
  return { userId: user.id, email: user.email, workspaceId, role: "owner" };
}

const byName = (a: WorkspaceOfUser, b: WorkspaceOfUser) =>
  a.name === b.name ? 0 : a.name === null ? 1 : b.name === null ? -1 : a.name.localeCompare(b.name);

export function listWorkspaces(database: Database, actor: Actor): Promise<WorkspaceOfUser[]> {
  return asMemberUser(database, actor.userId, async (transaction) => {
    const memberships = await membershipsOf(transaction, actor.userId);
    const listed: WorkspaceOfUser[] = [];
    for (const { workspaceId, role } of memberships) {
      await enterWorkspace(transaction, workspaceId);
      const [workspace] = await transaction
        .select({ name: workspaces.companyName })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId));
      listed.push({ id: workspaceId, name: workspace?.name ?? null, role, current: workspaceId === actor.workspaceId });
    }
    return listed.sort(byName);
  });
}
