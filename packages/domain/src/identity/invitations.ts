import { createHash, randomBytes } from "node:crypto";
import {
  and,
  asc,
  enterInvitation,
  enterWorkspace,
  eq,
  gt,
  inWorkspace,
  invitations,
  isNotNull,
  isNull,
  members,
  sql,
  users,
  workspaces,
  type Database,
  type InvitableRole,
  type Role,
  type Transaction,
} from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { EmailTransport } from "../billing/email-transport";
import { EmailNotConfigured } from "../billing/invoice-errors";
import { emailAddressProblem, isEmailAddress } from "../email-address";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { memberRatesOf, type MemberRates } from "../tracking/member-rate";
import { isUuid } from "../tracking/project";
import { Forbidden, type Actor } from "./identity";
import { invoiceEmailSenderOf } from "./workspace-settings";
import { refuseUnlessAdmin } from "./admins-only";
import type { BillingPort } from "./billing-port";
import { refuseOnTheFreePlan } from "./free-plan-limits";
import { followPaidMembers } from "./paid-members";
import { isInvitableRole, noInvitableRole } from "./roles";
import { displayName } from "./display-name";

export interface Invitation {
  id: string;
  email: string;
  role: InvitableRole;
  expiresAt: Date;
}

export interface InvitationDetails {
  email: string;
  role: InvitableRole;
  workspaceName: string | null;
}

interface OpenInvitation extends InvitationDetails {
  id: string;
  workspaceId: string;
}

export class InvitationNotFound extends Error {
  constructor() {
    super("This invitation link is not valid. Ask for a new invitation.");
  }
}

export class InvitationClosed extends Error {}

export class InvitationEmailNotSent extends Error {
  constructor(reason: string) {
    super(`The invitation could not be sent: ${reason}`);
  }
}

export class NoOpenInvitation extends Error {
  constructor() {
    super("This invitation is no longer open, or does not exist.");
  }
}

export interface TeamMember extends MemberRates {
  id: string;
  userId: string;
  name: string;
  displayName: string;
  email: string;
  role: Role;
}

export interface Team {
  members: TeamMember[];
  invitations: Invitation[];
}

export interface NewInvitation {
  email: string;
  role: InvitableRole;
}

export interface InvitationSending {
  transport: EmailTransport | null;
  appUrl: string;
  billing?: boolean | undefined;
}

const daysValid = 7;

const dayInMilliseconds = 24 * 60 * 60 * 1000;

const longDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

export function hashOfToken(token: string) {
  return createHash("sha256").update(token).digest("base64url");
}

function invitationEmailText(workspaceName: string, link: string, expiresAt: Date) {
  return [
    "Hello,",
    "",
    `You are invited to join ${workspaceName} on Huygen, to track your time with the team.`,
    "",
    `Accept the invitation: ${link}`,
    "",
    `The link works once, until ${longDate.format(expiresAt)}.`,
  ].join("\n");
}

function refuseUnlessAllowedToInvite(actor: Actor, role: InvitableRole) {
  refuseUnlessAdmin(actor, "team");
  if (role === "admin" && actor.role !== "owner") throw new Forbidden("Only the owner of the workspace invites admins.");
}

const alreadyAMember = "This person is already a member of the workspace.";

function validated({ email, role }: NewInvitation) {
  const address = email.trim().toLowerCase();
  rejectInvalid<keyof NewInvitation>({
    email: isEmailAddress(address) ? undefined : emailAddressProblem,
    role: isInvitableRole(role) ? undefined : noInvitableRole,
  });
  return { email: address, role };
}

function openAt(now: Date) {
  return and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, now));
}

async function refuseKnownAddress(transaction: Transaction, workspaceId: string, email: string, now: Date) {
  await transaction.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
  const [member] = await transaction
    .select({ userId: members.userId })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(and(eq(members.workspaceId, workspaceId), isNull(members.endedAt), eq(sql`lower(${users.email})`, email)));
  if (member) throw new InvalidInput<"email">({ email: alreadyAMember });
  const [invited] = await transaction
    .select({ id: invitations.id })
    .from(invitations)
    .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.email, email), openAt(now)));
  if (invited) {
    throw new InvalidInput<"email">({ email: "This email address already has an open invitation. Revoke it to send a new one." });
  }
}

const invitationColumns = { id: invitations.id, email: invitations.email, role: invitations.role, expiresAt: invitations.expiresAt };

export async function inviteColleague(
  database: Database,
  actor: Actor,
  input: NewInvitation,
  { transport, appUrl, billing = false }: InvitationSending,
  now = new Date(),
): Promise<Invitation> {
  const { email, role } = validated(input);
  refuseUnlessAllowedToInvite(actor, role);
  if (!transport) throw new EmailNotConfigured();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + daysValid * dayInMilliseconds);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await refuseOnTheFreePlan(transaction, actor, "members", { billing, now });
    await refuseKnownAddress(transaction, actor.workspaceId, email, now);
    const [invitation] = await transaction
      .insert(invitations)
      .values({ workspaceId: actor.workspaceId, email, role, tokenHash: hashOfToken(token), invitedByUserId: actor.userId, expiresAt })
      .returning(invitationColumns);
    await recordAudit(transaction, actor, { action: "workspace.member_invited", subjectId: invitation!.id, before: null, after: { email, role } });
    const sender = await invoiceEmailSenderOf(transaction, actor.workspaceId);
    const workspaceName = sender.name ?? "a workspace";
    await transport
      .send({
        from: { name: sender.name, address: transport.sendingAddress },
        replyTo: sender.replyTo,
        to: [email],
        subject: `Join ${workspaceName} on Huygen`,
        text: invitationEmailText(workspaceName, `${appUrl}/invitations/${token}`, expiresAt),
        attachments: [],
      })
      .catch((error: unknown) => {
        throw new InvitationEmailNotSent(error instanceof Error ? error.message : String(error));
      });
    return invitation!;
  });
}

export async function openInvitation(transaction: Transaction, token: string, now: Date): Promise<OpenInvitation> {
  const tokenHash = hashOfToken(token);
  await enterInvitation(transaction, tokenHash);
  const [found] = await transaction
    .select({ workspaceId: invitations.workspaceId })
    .from(invitations)
    .where(eq(invitations.tokenHash, tokenHash));
  if (!found) throw new InvitationNotFound();
  await enterWorkspace(transaction, found.workspaceId);
  const [invitation] = await transaction
    .select({
      id: invitations.id,
      workspaceId: invitations.workspaceId,
      email: invitations.email,
      role: invitations.role,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      revokedAt: invitations.revokedAt,
      workspaceName: workspaces.companyName,
    })
    .from(invitations)
    .innerJoin(workspaces, eq(workspaces.id, invitations.workspaceId))
    .where(and(eq(invitations.workspaceId, found.workspaceId), eq(invitations.tokenHash, tokenHash)))
    .for("update", { of: invitations });
  const { expiresAt, acceptedAt, revokedAt, ...open } = invitation!;
  if (revokedAt) throw new InvitationClosed("This invitation was revoked. Ask for a new invitation.");
  if (acceptedAt) throw new InvitationClosed("This invitation has already been used.");
  if (expiresAt <= now) throw new InvitationClosed("This invitation has expired. Ask for a new invitation.");
  return open;
}

export function getInvitation(database: Database, token: string, now = new Date()): Promise<InvitationDetails> {
  return database.transaction(async (transaction) => {
    const { email, role, workspaceName } = await openInvitation(transaction, token, now);
    return { email, role, workspaceName };
  });
}

export function refuseAnotherAddress(invitation: OpenInvitation, email: string, way: "Sign up" | "Sign in") {
  if (email.trim().toLowerCase() !== invitation.email) {
    throw new InvalidInput<"email">({ email: `This invitation is for another email address. ${way} with the address it was sent to.` });
  }
}

export async function acceptInvitation(
  transaction: Transaction,
  invitation: OpenInvitation,
  user: { id: string; email: string },
  now: Date,
  billing: BillingPort | null,
) {
  const { workspaceId } = invitation;
  await refuseOnTheFreePlan(transaction, { workspaceId, role: invitation.role }, "members", { billing: billing !== null, now });
  const [joined] = await transaction
    .insert(members)
    .values({ workspaceId, userId: user.id, role: invitation.role })
    .onConflictDoUpdate({
      target: [members.workspaceId, members.userId],
      set: { role: invitation.role, endedAt: null },
      setWhere: isNotNull(members.endedAt),
    })
    .returning({ userId: members.userId });
  if (!joined) throw new InvalidInput<"email">({ email: "You are already a member of this workspace." });
  await transaction
    .update(invitations)
    .set({ acceptedAt: now, acceptedByUserId: user.id })
    .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.id, invitation.id)));
  await recordAudit(transaction, { userId: user.id, workspaceId }, {
    action: "workspace.invitation_accepted",
    subjectId: invitation.id,
    before: { email: invitation.email, role: invitation.role },
    after: { userId: user.id, role: invitation.role },
  });
  await followPaidMembers(transaction, workspaceId, billing);
  return { userId: user.id, email: user.email, workspaceId, role: invitation.role };
}

export async function listTeam(database: Database, actor: Actor, now = new Date()): Promise<Team> {
  refuseUnlessAdmin(actor, "team");
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const people = await transaction
      .select({ id: members.id, userId: members.userId, name: users.name, displayName, email: users.email, role: members.role })
      .from(members)
      .innerJoin(users, eq(users.id, members.userId))
      .where(and(eq(members.workspaceId, workspaceId), isNull(members.endedAt)))
      .orderBy(asc(members.createdAt), asc(users.email));
    const ratesByUser = await memberRatesOf(transaction, workspaceId, people.map((person) => person.userId));
    return {
      members: people.map((person) => ({ ...person, ...ratesByUser.get(person.userId)! })),
      invitations: await transaction
        .select(invitationColumns)
        .from(invitations)
        .where(and(eq(invitations.workspaceId, workspaceId), openAt(now)))
        .orderBy(asc(invitations.createdAt), asc(invitations.email)),
    };
  });
}

export async function revokeInvitation(database: Database, actor: Actor, id: string, now = new Date()) {
  refuseUnlessAdmin(actor, "team");
  if (!isUuid(id)) throw new NoOpenInvitation();
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const [invitation] = await transaction
      .select(invitationColumns)
      .from(invitations)
      .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.id, id), openAt(now)))
      .for("update");
    if (!invitation) throw new NoOpenInvitation();
    refuseUnlessAllowedToInvite(actor, invitation.role);
    await transaction
      .update(invitations)
      .set({ revokedAt: now })
      .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.id, id)));
    await recordAudit(transaction, actor, {
      action: "workspace.invitation_revoked",
      subjectId: id,
      before: { email: invitation.email, role: invitation.role },
      after: null,
    });
  });
}
