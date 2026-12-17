import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { colleagueOf, withoutName } from "../../test/members";
import { listAuditRecords } from "../audit/list-audit-records";
import { listTeam } from "../identity/invitations";
import { changeProfile } from "../identity/profile";
import { createIdentity, Forbidden, type Actor } from "../identity/identity";
import { addClient } from "./add-client";
import { addMemberRate } from "./add-member-rate";
import { addProject } from "./add-project";
import { addTimeEntry } from "./add-time-entry";
import { changeProjectBillingMode } from "./change-project-billing-mode";
import { changeTimeEntry } from "./change-time-entry";
import { deleteTimeEntry } from "./delete-time-entry";
import { getWeek } from "./get-week";
import { listTimeEntries } from "./list-time-entries";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { TimeEntryNotFound } from "./time-entry-not-found";
import { TimeEntryOnInvoice } from "./time-entry-on-invoice";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const euros = (amount: number) => ({ amount, currency: "EUR" as const });

async function named(actor: Actor, name: string) {
  await changeProfile(database, actor, { name });
  return actor;
}

async function workspaceWithTeam() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  const owner = await named(actor, "Olivia Owner");
  const admin = await named(await colleagueOf(database, identity, owner, "admin"), "Adam Admin");
  const member = await named(await colleagueOf(database, identity, owner), "Mia Member");
  const client = await addClient(database, owner, acme);
  const project = await addProject(database, owner, { clientId: client.id, name: "Portal", hourlyRate: euros(9500) });
  return { owner, admin, member, clientId: client.id, projectId: project.id };
}

let team: Awaited<ReturnType<typeof workspaceWithTeam>>;

beforeAll(async () => {
  team = await workspaceWithTeam();
});

function idsOf(days: Awaited<ReturnType<typeof listTimeEntries>>) {
  return days.flatMap((day) => day.entries).map(({ id }) => id);
}

describe("an admin", () => {
  it("sees the time of everyone in the workspace with the person's name", async () => {
    const { owner, admin, member, projectId } = await workspaceWithTeam();
    const ownersEntry = await addTimeEntry(database, owner, { projectId, date: "2026-12-14", duration: "2:00" });
    const membersEntry = await addTimeEntry(database, member, { projectId, date: "2026-12-14", duration: "1:00" });

    const [day] = await listTimeEntries(database, admin);

    expect(day!.totalMinutes).toBe(180);
    expect(day!.entries.map(({ id, person }) => ({ id, person }))).toEqual([
      { id: ownersEntry.id, person: { id: owner.userId, name: "Olivia Owner" } },
      { id: membersEntry.id, person: { id: member.userId, name: "Mia Member" } },
    ]);
  });

  it("sees someone without a name by their email address, in the list, the week and the team alike", async () => {
    const unnamedOwner = await withoutName(
      database,
      (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor,
    );
    const admin = await colleagueOf(database, identity, unnamedOwner, "admin");
    const client = await addClient(database, unnamedOwner, acme);
    const project = await addProject(database, unnamedOwner, { clientId: client.id, name: "Portal", hourlyRate: euros(9500) });
    await addTimeEntry(database, unnamedOwner, { projectId: project.id, date: "2026-12-14", duration: "1:00" });
    const shown = { id: unnamedOwner.userId, name: unnamedOwner.email };

    const [day] = await listTimeEntries(database, admin);
    const week = await getWeek(database, admin, "2026-12-14");
    const team = await listTeam(database, admin);

    expect(day!.entries[0]!.person).toEqual(shown);
    expect(week.rows[0]!.person).toEqual(shown);
    expect(team.members.find(({ userId }) => userId === unnamedOwner.userId)).toMatchObject({ name: "", displayName: unnamedOwner.email });
  });

  it("filters the time list by person", async () => {
    const { owner, admin, member, projectId } = await workspaceWithTeam();
    await addTimeEntry(database, owner, { projectId, date: "2026-12-14", duration: "2:00" });
    const membersEntry = await addTimeEntry(database, member, { projectId, date: "2026-12-14", duration: "1:00" });

    expect(idsOf(await listTimeEntries(database, admin, { personId: member.userId }))).toEqual([membersEntry.id]);
  });

  it("sees a row per person in the week overview and filters it by person", async () => {
    const { owner, admin, member, projectId } = await workspaceWithTeam();
    await addTimeEntry(database, owner, { projectId, date: "2026-12-14", duration: "2:00" });
    const membersEntry = await addTimeEntry(database, member, { projectId, date: "2026-12-15", duration: "1:00" });

    const everyone = await getWeek(database, admin, "2026-12-14");
    const ofMember = await getWeek(database, admin, "2026-12-14", { personId: member.userId });

    expect(everyone.totalMinutes).toBe(180);
    expect(everyone.rows.map(({ person, totalMinutes }) => ({ name: person.name, totalMinutes }))).toEqual([
      { name: "Mia Member", totalMinutes: 60 },
      { name: "Olivia Owner", totalMinutes: 120 },
    ]);
    expect(ofMember.totalMinutes).toBe(60);
    expect(ofMember.rows).toHaveLength(1);
    expect(ofMember.rows[0]!.cells[1]!.entry).toEqual({ id: membersEntry.id, note: null });
  });

  it("logs time on behalf of a member at the member's default rate, not the admin's", async () => {
    const { owner, admin, member, projectId } = await workspaceWithTeam();
    await changeProjectBillingMode(database, owner, projectId, { billingMode: "person" });
    await addMemberRate(database, owner, admin.userId, { hourlyRate: euros(15000), startsOn: "2026-01-01" });
    await addMemberRate(database, owner, member.userId, { hourlyRate: euros(11000), startsOn: "2026-01-01" });

    const logged = await addTimeEntry(database, admin, { projectId, personId: member.userId, date: "2026-12-14", duration: "1:00" });

    expect(logged.hourlyRate).toEqual(euros(11000));
  });

  it("changes a member's time at the member's default rate, not the admin's", async () => {
    const { owner, admin, member, projectId } = await workspaceWithTeam();
    await changeProjectBillingMode(database, owner, projectId, { billingMode: "person" });
    await addMemberRate(database, owner, admin.userId, { hourlyRate: euros(15000), startsOn: "2026-01-01" });
    await addMemberRate(database, owner, member.userId, { hourlyRate: euros(11000), startsOn: "2026-01-01" });
    const logged = await addTimeEntry(database, member, { projectId, date: "2026-12-14", duration: "1:00" });

    const changed = await changeTimeEntry(database, admin, logged.id, { projectId, date: "2026-12-15", duration: "2:00" });

    expect(changed.hourlyRate).toEqual(euros(11000));
  });

  it("logs time on behalf of a member: the entry is the member's and the audit record names the admin", async () => {
    const { admin, member, projectId } = team;

    const logged = await addTimeEntry(database, admin, { projectId, personId: member.userId, date: "2026-12-14", duration: "1:30" });

    expect(logged.person).toEqual({ id: member.userId, name: "Mia Member" });
    expect(logged.hourlyRate).toEqual(euros(9500));
    expect(idsOf(await listTimeEntries(database, member))).toContain(logged.id);
    expect(await listAuditRecords(database, admin, logged.id)).toEqual([
      expect.objectContaining({ action: "time_entry.added", actorUserId: admin.userId, after: expect.objectContaining({ userId: member.userId }) }),
    ]);
  });

  it("changes and deletes a member's time, and the audit records name the admin", async () => {
    const { admin, member, projectId } = team;
    const entry = await addTimeEntry(database, member, { projectId, date: "2026-12-14", duration: "1:00" });

    const changed = await changeTimeEntry(database, admin, entry.id, { projectId, date: "2026-12-15", duration: "2:00" });
    await deleteTimeEntry(database, admin, entry.id);

    expect(changed).toMatchObject({ date: "2026-12-15", durationMinutes: 120, person: { id: member.userId } });
    expect(idsOf(await listTimeEntries(database, member))).not.toContain(entry.id);
    expect((await listAuditRecords(database, admin, entry.id)).map(({ action, actorUserId }) => ({ action, actorUserId }))).toEqual([
      { action: "time_entry.added", actorUserId: member.userId },
      { action: "time_entry.changed", actorUserId: admin.userId },
      { action: "time_entry.deleted", actorUserId: admin.userId },
    ]);
  });

  it("cannot change or delete a member's time once it is on an invoice", async () => {
    const { admin, member, clientId, projectId } = await workspaceWithTeam();
    const entry = await addTimeEntry(database, member, { projectId, date: "2026-12-14", duration: "1:00" });
    await createDraftInvoice(database, admin, { clientId, from: "2026-12-01", to: "2026-12-31" });

    await expect(changeTimeEntry(database, admin, entry.id, { projectId, date: "2026-12-14", duration: "2:00" })).rejects.toThrow(TimeEntryOnInvoice);
    await expect(deleteTimeEntry(database, admin, entry.id)).rejects.toThrow(TimeEntryOnInvoice);
  });

  it("cannot log time for someone outside the workspace", async () => {
    const { admin, projectId } = team;
    const { actor: stranger } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });

    await expect(
      addTimeEntry(database, admin, { projectId, personId: stranger.userId, date: "2026-12-14", duration: "1:00" }),
    ).rejects.toMatchObject({ fields: { personId: "Choose a person in this workspace." } });
  });
});

describe("a member", () => {
  const refusal = new Forbidden("Only the owner and admins work with the time of others.");

  it("cannot log time on behalf of anyone", async () => {
    const { owner, member, projectId } = team;

    await expect(addTimeEntry(database, member, { projectId, personId: owner.userId, date: "2026-12-14", duration: "1:00" })).rejects.toThrow(refusal);
  });

  it("cannot read the time of anyone else", async () => {
    const { owner, member } = team;

    await expect(listTimeEntries(database, member, { personId: owner.userId })).rejects.toThrow(refusal);
    await expect(getWeek(database, member, "2026-12-14", { personId: owner.userId })).rejects.toThrow(refusal);
  });

  it("can name themselves", async () => {
    const { member, projectId } = team;

    const logged = await addTimeEntry(database, member, { projectId, personId: member.userId, date: "2026-12-13", duration: "1:00" });

    expect(idsOf(await listTimeEntries(database, member, { personId: member.userId }))).toContain(logged.id);
  });

  it("cannot change or delete an admin's time", async () => {
    const { admin, member, projectId } = team;
    const entry = await addTimeEntry(database, admin, { projectId, date: "2026-12-14", duration: "1:00" });

    await expect(changeTimeEntry(database, member, entry.id, { projectId, date: "2026-12-14", duration: "0:30" })).rejects.toThrow(TimeEntryNotFound);
    await expect(deleteTimeEntry(database, member, entry.id)).rejects.toThrow(TimeEntryNotFound);
  });
});
