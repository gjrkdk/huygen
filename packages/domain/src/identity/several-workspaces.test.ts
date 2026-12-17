import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, eq, inWorkspace, members } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { createIdentity, InvalidCredentials, type Actor } from "./identity";
import { InvitationClosed, inviteColleague } from "./invitations";
import { listWorkspaces, NotAMember } from "./workspaces";
import { updateWorkspaceSettings } from "./workspace-settings";
import { listAuditRecords } from "../audit/list-audit-records";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const password = "correct horse battery";
const transport = fakeEmailTransport({ sendingAddress: "invitations@huygen.example" });
const sending = { transport, appUrl: "https://huygen.example" };

function uniqueEmail() {
  return `${randomUUID()}@example.com`;
}

async function named(actor: Actor, companyName: string) {
  await updateWorkspaceSettings(database, actor, {
    companyName,
    defaultVatRate: "21",
    taxName: "VAT",
    paymentTermDays: 30,
    invoiceEmailAddress: actor.email,
  });
  return actor;
}

async function ownerOf(companyName: string) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });
  return named(actor, companyName);
}

function tokenSentTo(address: string) {
  const email = transport.sentEmails().find(({ to }) => to.includes(address));
  const token = email?.text.match(/\/invitations\/([\w-]+)/)?.[1];
  if (!token) throw new Error(`No invitation was emailed to ${address}`);
  return token;
}

async function invite(owner: Actor, email: string, role: "admin" | "member" = "member") {
  await inviteColleague(database, owner, { email, role }, sending);
  return tokenSentTo(email);
}

async function inTwoWorkspaces() {
  const email = uniqueEmail();
  const { actor: own, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email, password });
  await named(own, "Own Studio");
  const other = await ownerOf("Other Agency");
  const token = await invite(other, email);
  await identity.acceptInvitation(sessionHeaders(sessionCookies), token);
  return { email, own, other, headers: sessionHeaders(sessionCookies) };
}

describe("accepting an invitation with an existing account", () => {
  it("adds the workspace to the signed in account and makes it the current one", async () => {
    const email = uniqueEmail();
    const { actor: own, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email, password });
    const other = await ownerOf("Other Agency");
    const token = await invite(other, email, "admin");

    const joined = await identity.acceptInvitation(sessionHeaders(sessionCookies), token);

    expect(joined).toEqual({ userId: own.userId, email, workspaceId: other.workspaceId, role: "admin" });
    expect(await identity.authenticate(sessionHeaders(sessionCookies))).toEqual(joined);
    expect(await listWorkspaces(database, joined)).toEqual([
      { id: other.workspaceId, name: "Other Agency", role: "admin", current: true },
      { id: own.workspaceId, name: null, role: "owner", current: false },
    ]);
  });

  it("refuses a signed in account with another email address, and keeps the invitation open", async () => {
    const { sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });
    const other = await ownerOf("Other Agency");
    const invitedEmail = uniqueEmail();
    const token = await invite(other, invitedEmail);

    expect(await invalidFieldsOf(identity.acceptInvitation(sessionHeaders(sessionCookies), token))).toEqual({
      email: "This invitation is for another email address. Sign in with the address it was sent to.",
    });
    await expect(identity.signUpThroughInvitation({ token, name: "Grace", email: invitedEmail, password })).resolves.toBeDefined();
  });

  it("signs in through the link and adds the workspace", async () => {
    const email = uniqueEmail();
    const { actor: own } = await identity.signUp({ name: "Ada Lovelace", email, password });
    const other = await ownerOf("Other Agency");
    const token = await invite(other, email);

    const { actor, sessionCookies } = await identity.signInThroughInvitation({ token, email, password });

    expect(actor).toEqual({ userId: own.userId, email, workspaceId: other.workspaceId, role: "member" });
    expect(await identity.authenticate(sessionHeaders(sessionCookies))).toEqual(actor);
  });

  it("refuses a wrong password and keeps the invitation open", async () => {
    const email = uniqueEmail();
    await identity.signUp({ name: "Ada Lovelace", email, password });
    const other = await ownerOf("Other Agency");
    const token = await invite(other, email);

    await expect(identity.signInThroughInvitation({ token, email, password: "wrong password" })).rejects.toThrow(InvalidCredentials);
    await expect(identity.signInThroughInvitation({ token, email, password })).resolves.toBeDefined();
  });

  it("refuses to sign in through the link with another account", async () => {
    const otherAccount = uniqueEmail();
    await identity.signUp({ name: "Ada Lovelace", email: otherAccount, password });
    const other = await ownerOf("Other Agency");
    const token = await invite(other, uniqueEmail());

    expect(await invalidFieldsOf(identity.signInThroughInvitation({ token, email: otherAccount, password }))).toEqual({
      email: "This invitation is for another email address. Sign in with the address it was sent to.",
    });
  });

  it("refuses an account that is already a member of the workspace, and keeps the invitation open", async () => {
    const email = uniqueEmail();
    const { actor: own, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email, password });
    const other = await ownerOf("Other Agency");
    const token = await invite(other, email);
    await inWorkspace(database, other.workspaceId, (transaction) =>
      transaction.insert(members).values({ workspaceId: other.workspaceId, userId: own.userId, role: "member" }),
    );

    expect(await invalidFieldsOf(identity.acceptInvitation(sessionHeaders(sessionCookies), token))).toEqual({
      email: "You are already a member of this workspace.",
    });
  });

  it("works once", async () => {
    const { email, headers } = await inTwoWorkspaces();
    const token = tokenSentTo(email);

    await expect(identity.acceptInvitation(headers, token)).rejects.toThrow(InvitationClosed);
  });

  it("records the acceptance in the joined workspace's audit log", async () => {
    const email = uniqueEmail();
    const { actor: own, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email, password });
    const other = await ownerOf("Other Agency");
    const invitation = await inviteColleague(database, other, { email, role: "member" }, sending);

    await identity.acceptInvitation(sessionHeaders(sessionCookies), tokenSentTo(email));

    expect((await listAuditRecords(database, other, invitation.id)).map(({ action, actorUserId }) => ({ action, actorUserId }))).toEqual([
      { action: "workspace.member_invited", actorUserId: other.userId },
      { action: "workspace.invitation_accepted", actorUserId: own.userId },
    ]);
  });
});

describe("switching workspaces", () => {
  it("changes the current workspace of the session", async () => {
    const { own, headers } = await inTwoWorkspaces();

    const switched = await identity.switchWorkspace(headers, own.workspaceId);

    expect(switched).toEqual(own);
    expect(await identity.authenticate(headers)).toEqual(own);
  });

  it("keeps the choice for the next sign in", async () => {
    const { email, own, other, headers } = await inTwoWorkspaces();
    await identity.switchWorkspace(headers, own.workspaceId);

    const { session } = await identity.signIn({ email, password });
    expect(session.workspaceId).toBe(own.workspaceId);

    await identity.switchWorkspace(headers, other.workspaceId);
    expect((await identity.signIn({ email, password })).session.workspaceId).toBe(other.workspaceId);
  });

  it("leaves another session of the same account in its own workspace", async () => {
    const { email, own, other, headers } = await inTwoWorkspaces();
    const { sessionCookies } = await identity.signIn({ email, password });

    await identity.switchWorkspace(headers, own.workspaceId);

    expect((await identity.authenticate(sessionHeaders(sessionCookies))).workspaceId).toBe(other.workspaceId);
  });

  it("refuses a workspace the account is not a member of", async () => {
    const { headers } = await inTwoWorkspaces();
    const stranger = await ownerOf("Stranger");

    await expect(identity.switchWorkspace(headers, stranger.workspaceId)).rejects.toThrow(NotAMember);
    await expect(identity.switchWorkspace(headers, "not-a-uuid")).rejects.toThrow(NotAMember);
  });

  it("moves to another workspace of the account when it is no longer a member of the current one", async () => {
    const { own, other, headers } = await inTwoWorkspaces();
    await inWorkspace(database, other.workspaceId, (transaction) => transaction.delete(members).where(eq(members.userId, own.userId)));

    expect(await identity.authenticate(headers)).toEqual(own);
  });
});

describe("creating a workspace", () => {
  it("makes the account its owner and the new workspace the current one", async () => {
    const { own, headers } = await inTwoWorkspaces();

    const created = await identity.createWorkspace(headers, { name: "  Side Project  " });

    expect(created).toEqual({ userId: own.userId, email: own.email, workspaceId: expect.any(String), role: "owner" });
    expect(await identity.authenticate(headers)).toEqual(created);
    expect((await listWorkspaces(database, created)).find(({ current }) => current)).toEqual({
      id: created.workspaceId,
      name: "Side Project",
      role: "owner",
      current: true,
    });
  });

  it("asks for a name", async () => {
    const { headers } = await inTwoWorkspaces();

    expect(await invalidFieldsOf(identity.createWorkspace(headers, { name: " " }))).toEqual({ name: "Enter a name for the workspace." });
  });
});
