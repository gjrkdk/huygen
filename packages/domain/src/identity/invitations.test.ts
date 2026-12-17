import { randomUUID } from "node:crypto";
import { asMemberUser, closeDatabase, createDatabase, eq, inWorkspace, members, type Role } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { EmailNotConfigured } from "../billing/invoice-errors";
import { updateWorkspaceSettings } from "./workspace-settings";
import { invalidFieldsOf } from "../../test/invalid-input";
import { createIdentity, Forbidden, type Actor } from "./identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { getInvitation, InvitationNotFound, inviteColleague, listTeam, NoOpenInvitation, revokeInvitation } from "./invitations";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const password = "correct horse battery";
const appUrl = "https://huygen.example";
const transport = fakeEmailTransport({ sendingAddress: "invitations@huygen.example" });
const sending = { transport, appUrl };

function uniqueEmail() {
  return `${randomUUID()}@example.com`;
}

function emailsTo(address: string) {
  return transport.sentEmails().filter(({ to }) => to.includes(address));
}

function linkIn(address: string) {
  const [email] = emailsTo(address);
  const link = email?.text.match(/https:\/\/huygen\.example\/invitations\/[\w-]+/)?.[0];
  if (!link) throw new Error(`No invitation link was emailed to ${address}`);
  return link;
}

async function owner() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });
  await updateWorkspaceSettings(database, actor, {
    companyName: "Gent Studio BV",
    defaultVatRate: "21",
    taxName: "VAT",
    paymentTermDays: 30,
    invoiceEmailAddress: "office@gentstudio.example",
  });
  return actor;
}

async function withRole(workspaceOwner: Actor, role: Role): Promise<Actor> {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });
  await inWorkspace(database, actor.workspaceId, (transaction) => transaction.delete(members).where(eq(members.userId, actor.userId)));
  await inWorkspace(database, workspaceOwner.workspaceId, (transaction) =>
    transaction.insert(members).values({ workspaceId: workspaceOwner.workspaceId, userId: actor.userId, role }),
  );
  return { ...actor, workspaceId: workspaceOwner.workspaceId, role };
}

function tokenIn(address: string) {
  return linkIn(address).split("/").pop()!;
}

function workspacesOf(userId: string) {
  return asMemberUser(database, userId, (transaction) =>
    transaction.select({ workspaceId: members.workspaceId, role: members.role }).from(members).where(eq(members.userId, userId)),
  );
}

async function invited(role: "admin" | "member" = "member", now?: Date) {
  const email = uniqueEmail();
  await inviteColleague(database, workspaceOwner, { email, role }, sending, now);
  return { email, token: tokenIn(email) };
}

let workspaceOwner: Actor;

beforeAll(async () => {
  workspaceOwner = await owner();
});

describe("inviteColleague", () => {
  it("emails the invited address a link to join the workspace, with the workspace's invoice email address as reply-to", async () => {
    const admin = await withRole(workspaceOwner, "admin");
    const email = uniqueEmail();

    const invitation = await inviteColleague(database, admin, { email, role: "member" }, sending, new Date("2026-12-16T10:00:00Z"));

    expect(invitation).toEqual({ id: expect.any(String), email, role: "member", expiresAt: new Date("2026-12-23T10:00:00Z") });
    const [sent] = emailsTo(email);
    expect(sent).toMatchObject({
      from: { name: "Gent Studio BV", address: "invitations@huygen.example" },
      replyTo: "office@gentstudio.example",
      to: [email],
      subject: "Join Gent Studio BV on Huygen",
      attachments: [],
    });
    expect(sent!.text).toContain(linkIn(email));
    expect(sent!.text).toContain("The link works once, until 23 December 2026.");
  });

  it("lets the owner invite an admin", async () => {
    const email = uniqueEmail();

    await inviteColleague(database, workspaceOwner, { email, role: "admin" }, sending);

    expect(emailsTo(email)).toHaveLength(1);
  });

  it("refuses an admin who invites an admin, and a member who invites anyone", async () => {
    const admin = await withRole(workspaceOwner, "admin");
    const member = await withRole(workspaceOwner, "member");
    const email = uniqueEmail();

    await expect(inviteColleague(database, admin, { email, role: "admin" }, sending)).rejects.toThrow(
      "Only the owner of the workspace invites admins.",
    );
    await expect(inviteColleague(database, member, { email, role: "member" }, sending)).rejects.toThrow(Forbidden);
    expect(emailsTo(email)).toEqual([]);
  });

  it("refuses an address that is not an email address and a role other than admin or member", async () => {
    expect(await invalidFieldsOf(inviteColleague(database, workspaceOwner, { email: "not an address", role: "member" }, sending))).toEqual({
      email: "Enter an email address, such as billing@example.com.",
    });
    expect(
      await invalidFieldsOf(inviteColleague(database, workspaceOwner, { email: uniqueEmail(), role: "owner" as "admin" }, sending)),
    ).toEqual({ role: "Choose admin or member." });
  });

  it("refuses an address that is already a member of the workspace, whatever its case", async () => {
    const member = await withRole(workspaceOwner, "member");

    expect(
      await invalidFieldsOf(inviteColleague(database, workspaceOwner, { email: member.email.toUpperCase(), role: "member" }, sending)),
    ).toEqual({ email: "This person is already a member of the workspace." });
  });

  it("refuses an address with an open invitation, and invites it again once that one has expired", async () => {
    const email = uniqueEmail();
    await inviteColleague(database, workspaceOwner, { email, role: "member" }, sending, new Date("2026-12-01T10:00:00Z"));

    expect(
      await invalidFieldsOf(inviteColleague(database, workspaceOwner, { email, role: "admin" }, sending, new Date("2026-12-08T09:59:00Z"))),
    ).toEqual({ email: "This email address already has an open invitation. Revoke it to send a new one." });
    await inviteColleague(database, workspaceOwner, { email, role: "member" }, sending, new Date("2026-12-08T10:00:00Z"));
    expect(emailsTo(email)).toHaveLength(2);
  });

  it("invites the same address to two workspaces", async () => {
    const email = uniqueEmail();
    const otherOwner = await owner();

    await inviteColleague(database, workspaceOwner, { email, role: "member" }, sending);
    await inviteColleague(database, otherOwner, { email, role: "member" }, sending);

    expect(emailsTo(email)).toHaveLength(2);
  });
});

describe("an invitation whose email cannot be sent", () => {
  it("is not kept, so the address can be invited again", async () => {
    const teamOwner = await owner();
    const email = uniqueEmail();
    transport.failWith(new Error("421 Service not available"));

    await expect(inviteColleague(database, teamOwner, { email, role: "member" }, sending)).rejects.toThrow(
      "The invitation could not be sent: 421 Service not available",
    );
    transport.failWith(null);

    expect((await listTeam(database, teamOwner)).invitations).toEqual([]);
    await inviteColleague(database, teamOwner, { email, role: "member" }, sending);
  });

  it("needs email set up on the server", async () => {
    await expect(inviteColleague(database, workspaceOwner, { email: uniqueEmail(), role: "member" }, { transport: null, appUrl })).rejects.toThrow(
      EmailNotConfigured,
    );
  });
});

describe("getInvitation", () => {
  it("shows the invited address, the role and the workspace to the person with the link", async () => {
    const { email, token } = await invited("admin");

    expect(await getInvitation(database, token)).toEqual({ email, role: "admin", workspaceName: "Gent Studio BV" });
  });
});

describe("signUpThroughInvitation", () => {
  it("creates the account with its name and the membership in the inviting workspace, and no workspace of its own", async () => {
    const { email, token } = await invited("member");

    const { actor, sessionCookies } = await identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password });

    expect(actor).toEqual({ userId: expect.any(String), email, workspaceId: workspaceOwner.workspaceId, role: "member" });
    expect(await identity.authenticate(sessionHeaders(sessionCookies))).toEqual(actor);
    expect(await workspacesOf(actor.userId)).toEqual([{ workspaceId: workspaceOwner.workspaceId, role: "member" }]);
  });

  it("refuses another email address than the invited one, and keeps the invitation open", async () => {
    const { token } = await invited();

    expect(
      await invalidFieldsOf(identity.signUpThroughInvitation({ token, name: "Grace Hopper", email: uniqueEmail(), password })),
    ).toEqual({ email: "This invitation is for another email address. Sign up with the address it was sent to." });
    await expect(getInvitation(database, token)).resolves.toMatchObject({ role: "member" });
  });

  it("asks for a name", async () => {
    const { email, token } = await invited();

    expect(await invalidFieldsOf(identity.signUpThroughInvitation({ token, name: "  ", email, password }))).toEqual({
      name: "Enter your name.",
    });
  });

  it("works once", async () => {
    const { email, token } = await invited();
    await identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password });

    await expect(identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password })).rejects.toThrow(
      "This invitation has already been used.",
    );
    await expect(getInvitation(database, token)).rejects.toThrow("This invitation has already been used.");
  });

  it("stops working 7 days after it was sent", async () => {
    const { email, token } = await invited("member", new Date("2026-12-01T10:00:00Z"));

    await expect(getInvitation(database, token, new Date("2026-12-08T09:59:59Z"))).resolves.toMatchObject({ email });
    await expect(
      identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password }, new Date("2026-12-08T10:00:00Z")),
    ).rejects.toThrow("This invitation has expired. Ask for a new invitation.");
  });

  it("refuses a link that was never sent", async () => {
    await expect(
      identity.signUpThroughInvitation({ token: "made-up", name: "Grace Hopper", email: uniqueEmail(), password }),
    ).rejects.toThrow(InvitationNotFound);
  });
});

describe("listTeam", () => {
  it("lists the members with their name and role, and the open invitations", async () => {
    const teamOwner = await owner();
    const email = uniqueEmail();
    await inviteColleague(database, teamOwner, { email, role: "member" }, sending);
    const { actor: joined } = await identity.signUpThroughInvitation({ token: tokenIn(email), name: "Grace Hopper", email, password });
    const pending = await inviteColleague(database, teamOwner, { email: uniqueEmail(), role: "admin" }, sending);
    const revoked = await inviteColleague(database, teamOwner, { email: uniqueEmail(), role: "member" }, sending);
    await revokeInvitation(database, teamOwner, revoked.id);
    await inviteColleague(database, teamOwner, { email: uniqueEmail(), role: "member" }, sending, new Date("2026-01-01T00:00:00Z"));

    expect(await listTeam(database, teamOwner)).toEqual({
      members: [
        { id: expect.any(String), userId: teamOwner.userId, name: "Ada Lovelace", displayName: "Ada Lovelace", email: teamOwner.email, role: "owner", hourlyRate: null, rates: [] },
        { id: expect.any(String), userId: joined.userId, name: "Grace Hopper", displayName: "Grace Hopper", email, role: "member", hourlyRate: null, rates: [] },
      ],
      invitations: [pending],
    });
  });

  it("is refused to a member", async () => {
    const member = await withRole(workspaceOwner, "member");

    await expect(listTeam(database, member)).rejects.toThrow(Forbidden);
  });
});

describe("revokeInvitation", () => {
  it("stops the link from working", async () => {
    const { email, token } = await invited();
    const [invitation] = (await listTeam(database, workspaceOwner)).invitations.filter((open) => open.email === email);

    await revokeInvitation(database, workspaceOwner, invitation!.id);

    await expect(identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password })).rejects.toThrow(
      "This invitation was revoked. Ask for a new invitation.",
    );
  });

  it("lets an admin revoke an invitation for a member but not for an admin", async () => {
    const admin = await withRole(workspaceOwner, "admin");
    const forMember = await inviteColleague(database, workspaceOwner, { email: uniqueEmail(), role: "member" }, sending);
    const forAdmin = await inviteColleague(database, workspaceOwner, { email: uniqueEmail(), role: "admin" }, sending);

    await revokeInvitation(database, admin, forMember.id);

    await expect(revokeInvitation(database, admin, forAdmin.id)).rejects.toThrow("Only the owner of the workspace invites admins.");
  });

  it("refuses an invitation that is no longer open, or of another workspace", async () => {
    const invitation = await inviteColleague(database, workspaceOwner, { email: uniqueEmail(), role: "member" }, sending);
    await revokeInvitation(database, workspaceOwner, invitation.id);

    await expect(revokeInvitation(database, workspaceOwner, invitation.id)).rejects.toThrow(NoOpenInvitation);
    const elsewhere = await inviteColleague(database, await owner(), { email: uniqueEmail(), role: "member" }, sending);
    await expect(revokeInvitation(database, workspaceOwner, elsewhere.id)).rejects.toThrow(NoOpenInvitation);
    await expect(revokeInvitation(database, workspaceOwner, "not-an-id")).rejects.toThrow(NoOpenInvitation);
  });
});

describe("the audit log", () => {
  it("records who invited, who accepted and who revoked", async () => {
    const admin = await withRole(workspaceOwner, "admin");
    const email = uniqueEmail();
    const accepted = await inviteColleague(database, admin, { email, role: "member" }, sending);
    const { actor: joined } = await identity.signUpThroughInvitation({ token: tokenIn(email), name: "Grace Hopper", email, password });
    const revoked = await inviteColleague(database, admin, { email: uniqueEmail(), role: "member" }, sending);
    await revokeInvitation(database, workspaceOwner, revoked.id);

    expect(await listAuditRecords(database, workspaceOwner, accepted.id)).toMatchObject([
      { action: "workspace.member_invited", actorUserId: admin.userId, before: null, after: { email, role: "member" } },
      { action: "workspace.invitation_accepted", actorUserId: joined.userId, after: { userId: joined.userId, role: "member" } },
    ]);
    expect(await listAuditRecords(database, workspaceOwner, revoked.id)).toMatchObject([
      { action: "workspace.member_invited", actorUserId: admin.userId },
      { action: "workspace.invitation_revoked", actorUserId: workspaceOwner.userId, after: null },
    ]);
  });
});
