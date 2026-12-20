import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, eq, inWorkspace, invitations, members, oauthClients } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { listAuditRecords } from "../audit/list-audit-records";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { addClient } from "../tracking/add-client";
import { addMemberRate } from "../tracking/add-member-rate";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { listTimeEntries } from "../tracking/list-time-entries";
import { startTimer } from "../tracking/start-timer";
import { connectApp, listConnectedApps } from "./connected-apps";
import { createIdentity, Forbidden, NoWorkspace, type Actor } from "./identity";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { getInvitation, inviteColleague, listTeam } from "./invitations";
import { changeProfile } from "./profile";
import { MemberNotFound } from "./person";
import { changeRole, leaveWorkspace, removeMember, transferOwnership } from "./team-changes";
import { updateWorkspaceSettings } from "./workspace-settings";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const password = "correct horse battery";

const transport = fakeEmailTransport({ sendingAddress: "invitations@huygen.example" });
const sending = { transport, appUrl: "https://huygen.example" };

function latestTokenTo(address: string) {
  const link = transport
    .sentEmails()
    .filter(({ to }) => to.includes(address))
    .at(-1)
    ?.text.match(/https:\/\/huygen\.example\/invitations\/[\w-]+/)?.[0];
  if (!link) throw new Error(`No invitation link was emailed to ${address}`);
  return link.split("/").pop()!;
}

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

interface Colleague {
  actor: Actor;
  headers: Headers;
}

async function workspace() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password });
  await updateWorkspaceSettings(database, actor, {
    companyName: "Gent Studio BV",
    defaultVatRate: "21",
    taxName: "VAT",
    paymentTermDays: 30,
    invoiceEmailAddress: "office@gentstudio.example",
  });
  const clientId = (await addClient(database, actor, acme)).id;
  const projectId = (await addProject(database, actor, { clientId, name: "Portal", hourlyRate: { amount: 9500, currency: "EUR" } })).id;
  return { owner: actor, clientId, projectId };
}

async function colleague(owner: Actor, role: "admin" | "member", name = "Grace Hopper"): Promise<Colleague> {
  const { actor, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password });
  await inWorkspace(database, actor.workspaceId, (transaction) => transaction.delete(members).where(eq(members.userId, actor.userId)));
  await inWorkspace(database, owner.workspaceId, (transaction) =>
    transaction.insert(members).values({ workspaceId: owner.workspaceId, userId: actor.userId, role }),
  );
  const joined = { ...actor, workspaceId: owner.workspaceId, role };
  await changeProfile(database, joined, { name });
  return { actor: joined, headers: sessionHeaders(sessionCookies) };
}

async function connectedAppOf(actor: Actor) {
  const clientId = randomUUID();
  await database.insert(oauthClients).values({ id: clientId, clientId, name: "Test Agent", redirectUris: ["http://127.0.0.1/callback"] });
  await connectApp(database, actor, clientId, "full");
}

function membershipIdOf(team: Awaited<ReturnType<typeof listTeam>>, userId: string) {
  return team.members.find((member) => member.userId === userId)!.id;
}

describe("removeMember", () => {
  let owner: Actor;
  let clientId: string;
  let projectId: string;

  beforeAll(async () => {
    ({ owner, clientId, projectId } = await workspace());
  });

  it("ends the membership but keeps the time, revokes the apps and stops the timer", async () => {
    const { actor: member, headers } = await colleague(owner, "member", "Ada Lovelace");
    await addTimeEntry(database, member, { projectId, date: "2026-11-10", duration: "2:00" });
    await startTimer(database, member, { projectId, date: "2026-12-15" }, new Date("2026-12-15T09:00:00Z"));
    await connectedAppOf(member);
    const membershipId = membershipIdOf(await listTeam(database, owner), member.userId);

    await removeMember(database, owner, member.userId, { now: new Date("2026-12-15T10:30:00Z") });

    expect((await listTeam(database, owner)).members.map(({ userId }) => userId)).not.toContain(member.userId);
    await expect(identity.authenticate(headers)).rejects.toThrow(NoWorkspace);
    expect(await listConnectedApps(database, member)).toEqual([]);
    const days = await listTimeEntries(database, member);
    expect(days.flatMap(({ entries }) => entries).map(({ date, durationMinutes, person }) => ({ date, durationMinutes, person: person.name }))).toEqual([
      { date: "2026-12-15", durationMinutes: 90, person: "Ada Lovelace (removed)" },
      { date: "2026-11-10", durationMinutes: 120, person: "Ada Lovelace (removed)" },
    ]);
    const draft = await createDraftInvoice(database, owner, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-15");
    const entries = draft.lines.flatMap((line) => (line.kind === "time" ? line.entries : []));
    expect(entries.map(({ person, invoicedMinutes }) => ({ person, invoicedMinutes }))).toEqual([
      { person: "Ada Lovelace (removed)", invoicedMinutes: 120 },
    ]);
    expect(await listAuditRecords(database, owner, membershipId)).toEqual([
      expect.objectContaining({
        action: "workspace.member_removed",
        actorUserId: owner.userId,
        before: { userId: member.userId, role: "member" },
        after: null,
      }),
    ]);
  });

  it("lets an admin remove a member, but only the owner removes an admin", async () => {
    const { actor: admin } = await colleague(owner, "admin");
    const { actor: otherAdmin } = await colleague(owner, "admin");
    const { actor: member } = await colleague(owner, "member");

    await removeMember(database, admin, member.userId);
    await expect(removeMember(database, admin, otherAdmin.userId)).rejects.toThrow(new Forbidden("Only the owner removes admins."));
    await removeMember(database, owner, otherAdmin.userId);

    const remaining = (await listTeam(database, owner)).members.map(({ userId }) => userId);
    expect(remaining).toContain(admin.userId);
    expect(remaining).not.toContain(member.userId);
    expect(remaining).not.toContain(otherAdmin.userId);
  });

  it("refuses a member and never removes the owner", async () => {
    const { actor: admin } = await colleague(owner, "admin");
    const { actor: member } = await colleague(owner, "member");
    const { actor: otherMember } = await colleague(owner, "member");

    await expect(removeMember(database, member, otherMember.userId)).rejects.toThrow(Forbidden);
    await expect(removeMember(database, admin, owner.userId)).rejects.toThrow(
      new Forbidden("The owner cannot be removed. The owner hands the ownership to an admin first."),
    );
    await expect(removeMember(database, owner, owner.userId)).rejects.toThrow(Forbidden);
    await expect(removeMember(database, admin, admin.userId)).rejects.toThrow(
      new Forbidden("Leave the workspace instead of removing yourself."),
    );
  });

  it("does not find someone outside the team or already removed", async () => {
    const { actor: member } = await colleague(owner, "member");
    const { owner: stranger } = await workspace();
    await removeMember(database, owner, member.userId);

    await expect(removeMember(database, owner, member.userId)).rejects.toThrow(MemberNotFound);
    await expect(removeMember(database, owner, stranger.userId)).rejects.toThrow(MemberNotFound);
  });
  it("no longer takes time or a default rate for a removed person", async () => {
    const { actor: member } = await colleague(owner, "member");
    await removeMember(database, owner, member.userId);

    expect(
      await invalidFieldsOf(addTimeEntry(database, owner, { projectId, personId: member.userId, date: "2026-12-15", duration: "1:00" })),
    ).toEqual({ personId: "Choose a person in this workspace." });
    await expect(addMemberRate(database, owner, member.userId, { hourlyRate: { amount: 9000, currency: "EUR" } })).rejects.toThrow(MemberNotFound);
  });

  it("reopens the same membership when a removed person accepts a new invitation, with the new role and their old time", async () => {
    const { actor: member } = await colleague(owner, "member", "Ada Lovelace");
    const kept = await addTimeEntry(database, member, { projectId, date: "2026-11-12", duration: "1:00" });
    const membershipId = membershipIdOf(await listTeam(database, owner), member.userId);
    await removeMember(database, owner, member.userId);

    await inviteColleague(database, owner, { email: member.email, role: "admin" }, sending);
    const { actor: rejoined, sessionCookies } = await identity.signInThroughInvitation({
      token: latestTokenTo(member.email),
      email: member.email,
      password,
    });

    expect(rejoined).toMatchObject({ userId: member.userId, workspaceId: owner.workspaceId, role: "admin" });
    expect(await identity.authenticate(sessionHeaders(sessionCookies))).toMatchObject({ workspaceId: owner.workspaceId, role: "admin" });
    expect((await listTeam(database, owner)).members).toContainEqual(
      expect.objectContaining({ id: membershipId, userId: member.userId, role: "admin" }),
    );
    const entries = (await listTimeEntries(database, rejoined)).flatMap((day) => day.entries);
    expect(entries.find(({ id }) => id === kept.id)?.person).toEqual({ id: member.userId, name: "Ada Lovelace" });
  });

  it("still refuses an invitation of someone whose membership has not ended", async () => {
    const { actor: member } = await colleague(owner, "member");
    await removeMember(database, owner, member.userId);
    await inviteColleague(database, owner, { email: member.email, role: "member" }, sending);
    const token = latestTokenTo(member.email);
    await identity.signInThroughInvitation({ token, email: member.email, password });
    await inWorkspace(database, owner.workspaceId, (transaction) =>
      transaction.update(invitations).set({ acceptedAt: null, acceptedByUserId: null }).where(eq(invitations.email, member.email)),
    );

    expect(await invalidFieldsOf(identity.signInThroughInvitation({ token, email: member.email, password }))).toEqual({
      email: "You are already a member of this workspace.",
    });
  });

  it("keeps the open invitations a removed admin sent", async () => {
    const { actor: admin } = await colleague(owner, "admin");
    const invitee = `${randomUUID()}@example.com`;
    await inviteColleague(database, admin, { email: invitee, role: "member" }, sending);

    await removeMember(database, owner, admin.userId);

    await expect(getInvitation(database, latestTokenTo(invitee))).resolves.toMatchObject({ email: invitee, role: "member" });
  });
});

describe("leaveWorkspace", () => {
  let owner: Actor;
  let projectId: string;

  beforeAll(async () => {
    ({ owner, projectId } = await workspace());
  });

  it("ends the membership of a member or admin, keeps the time and writes an audit record", async () => {
    const { actor: admin, headers } = await colleague(owner, "admin", "Alan Turing");
    await addTimeEntry(database, admin, { projectId, date: "2026-11-12", duration: "1:00" });
    await startTimer(database, admin, { projectId, date: "2026-12-15" }, new Date("2026-12-15T09:00:00Z"));
    await connectedAppOf(admin);
    const membershipId = membershipIdOf(await listTeam(database, owner), admin.userId);

    await leaveWorkspace(database, admin, { now: new Date("2026-12-15T09:45:00Z") });

    await expect(identity.authenticate(headers)).rejects.toThrow(NoWorkspace);
    expect(await listConnectedApps(database, admin)).toEqual([]);
    const entries = (await listTimeEntries(database, admin)).flatMap((day) => day.entries);
    expect(entries.map(({ durationMinutes, person }) => ({ durationMinutes, person: person.name }))).toEqual([
      { durationMinutes: 45, person: "Alan Turing (removed)" },
      { durationMinutes: 60, person: "Alan Turing (removed)" },
    ]);
    expect(await listAuditRecords(database, owner, membershipId)).toEqual([
      expect.objectContaining({ action: "workspace.member_left", actorUserId: admin.userId, before: { userId: admin.userId, role: "admin" }, after: null }),
    ]);
  });

  it("refuses the owner, who hands the ownership over first", async () => {
    await expect(leaveWorkspace(database, owner)).rejects.toThrow(
      new Forbidden("The owner cannot leave. Hand the ownership to an admin first."),
    );
  });
});

describe("changeRole", () => {
  let owner: Actor;

  beforeAll(async () => {
    ({ owner } = await workspace());
  });

  it("lets the owner make a member an admin and an admin a member, with audit records", async () => {
    const { actor: member, headers } = await colleague(owner, "member");
    const membershipId = membershipIdOf(await listTeam(database, owner), member.userId);

    await changeRole(database, owner, member.userId, "admin");
    expect(await identity.authenticate(headers)).toMatchObject({ role: "admin" });
    await changeRole(database, owner, member.userId, "member");
    expect(await identity.authenticate(headers)).toMatchObject({ role: "member" });

    expect((await listAuditRecords(database, owner, membershipId)).map(({ action, before, after }) => ({ action, before, after }))).toEqual([
      { action: "workspace.role_changed", before: { userId: member.userId, role: "member" }, after: { userId: member.userId, role: "admin" } },
      { action: "workspace.role_changed", before: { userId: member.userId, role: "admin" }, after: { userId: member.userId, role: "member" } },
    ]);
  });

  it("is for the owner only and never changes the owner", async () => {
    const { actor: admin } = await colleague(owner, "admin");
    const { actor: member } = await colleague(owner, "member");

    await expect(changeRole(database, admin, member.userId, "admin")).rejects.toThrow(new Forbidden("Only the owner changes roles."));
    await expect(changeRole(database, owner, owner.userId, "admin")).rejects.toThrow(
      new Forbidden("The owner's role changes only by handing the ownership to an admin."),
    );
    expect(await invalidFieldsOf(changeRole(database, owner, member.userId, "owner" as "admin"))).toEqual({ role: "Choose admin or member." });
  });
});

describe("transferOwnership", () => {
  it("makes an admin the owner and the owner an admin, with an audit record", async () => {
    const { owner } = await workspace();
    const { actor: admin, headers } = await colleague(owner, "admin");
    const workspaceRecords = async () =>
      (await listAuditRecords(database, owner, owner.workspaceId)).filter(({ action }) => action === "workspace.ownership_transferred");

    await transferOwnership(database, owner, admin.userId);

    expect(await identity.authenticate(headers)).toMatchObject({ role: "owner" });
    const roles = (await listTeam(database, { ...admin, role: "owner" })).members.map(({ userId, role }) => ({ userId, role }));
    expect(roles).toEqual([
      { userId: owner.userId, role: "admin" },
      { userId: admin.userId, role: "owner" },
    ]);
    expect(await workspaceRecords()).toEqual([
      expect.objectContaining({
        action: "workspace.ownership_transferred",
        actorUserId: owner.userId,
        before: { ownerUserId: owner.userId },
        after: { ownerUserId: admin.userId },
      }),
    ]);
  });

  it("reads the actor's role again, so a request of the former owner made with the old role is refused", async () => {
    const { owner } = await workspace();
    const { actor: admin } = await colleague(owner, "admin");
    const { actor: otherAdmin } = await colleague(owner, "admin");
    await transferOwnership(database, owner, admin.userId);

    await expect(changeRole(database, owner, otherAdmin.userId, "member")).rejects.toThrow(new Forbidden("Only the owner changes roles."));
    await expect(removeMember(database, owner, otherAdmin.userId)).rejects.toThrow(new Forbidden("Only the owner removes admins."));
    await expect(transferOwnership(database, owner, otherAdmin.userId)).rejects.toThrow(
      new Forbidden("Only the owner hands the ownership to an admin."),
    );
  });

  it("goes only from the owner to an admin", async () => {
    const { owner } = await workspace();
    const { actor: admin } = await colleague(owner, "admin");
    const { actor: member } = await colleague(owner, "member");

    await expect(transferOwnership(database, admin, admin.userId)).rejects.toThrow(
      new Forbidden("Only the owner hands the ownership to an admin."),
    );
    await expect(transferOwnership(database, owner, member.userId)).rejects.toThrow(
      new Forbidden("Hand the ownership to an admin. Make this member an admin first."),
    );
    await expect(transferOwnership(database, owner, owner.userId)).rejects.toThrow(Forbidden);
    expect((await listTeam(database, owner)).members.filter(({ role }) => role === "owner")).toEqual([
      expect.objectContaining({ userId: owner.userId }),
    ]);
  });
});
