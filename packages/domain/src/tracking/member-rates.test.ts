import { randomUUID } from "node:crypto";
import { and, asc, auditRecords, closeDatabase, createDatabase, eq, inWorkspace, type AuditAction, type BillingMode } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { colleagueOf } from "../../test/members";
import { testIdentityOptions } from "../../test/identity";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { deleteDraftInvoice } from "../billing/delete-draft-invoice";
import type { Currency } from "../currency";
import { createIdentity, Forbidden, type Actor } from "../identity/identity";
import { listTeam } from "../identity/invitations";
import { InvalidInput } from "../invalid-input";
import { addClient } from "./add-client";
import { MemberNotFound } from "../identity/person";
import { addMemberRate } from "./add-member-rate";
import { addProject } from "./add-project";
import { addProjectRate } from "./add-project-rate";
import { addTaskRate } from "./add-task-rate";
import { addTask } from "./add-task";
import { addTimeEntry } from "./add-time-entry";
import { changeProjectBillingMode } from "./change-project-billing-mode";
import { changeProjectTasks } from "./change-project-tasks";
import { changeTimeEntry } from "./change-time-entry";
import { listTimeEntries } from "./list-time-entries";
import { startTimer } from "./start-timer";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const euros = (amount: number) => ({ amount, currency: "EUR" as const });

async function workspaceWithProject({ billingMode = "person" as BillingMode, currency = "EUR" as Currency } = {}) {
  const { actor: owner } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  const client = await addClient(database, owner, {
    name: "Acme",
    street: "Keizersgracht 1",
    postalCode: "1015 CJ",
    city: "Amsterdam",
    country: "NL",
    currency,
  });
  const project = await addProject(database, owner, {
    clientId: client.id,
    name: "Website",
    hourlyRate: { amount: 9000, currency },
    startsOn: "2026-01-01",
  });
  if (billingMode === "person") await changeProjectBillingMode(database, owner, project.id, { billingMode });
  const colleague = await colleagueOf(database, identity, owner, "admin");
  const member = await colleagueOf(database, identity, owner);
  return { owner, colleague, member, client, project };
}

function log(actor: Actor, projectId: string, date: string, taskId?: string) {
  return addTimeEntry(database, actor, { projectId, taskId, date, duration: "1" });
}

function auditOf(admin: Actor, action: AuditAction) {
  return inWorkspace(database, admin.workspaceId, (transaction) =>
    transaction
      .select()
      .from(auditRecords)
      .where(and(eq(auditRecords.workspaceId, admin.workspaceId), eq(auditRecords.action, action)))
      .orderBy(asc(auditRecords.occurredAt)),
  );
}

async function ratesOf(actor: Actor) {
  const entries = (await listTimeEntries(database, actor, { personId: actor.userId })).flatMap((day) => day.entries);
  return Object.fromEntries(entries.map((entry) => [`${entry.date}${entry.onInvoice ? " invoiced" : ""}`, entry.hourlyRate?.amount]));
}

describe("a member's default rate", () => {
  it("is set by an admin with a start date and shows on the team", async () => {
    const { owner, member } = await workspaceWithProject();

    await addMemberRate(database, owner, member.userId, { hourlyRate: euros(12000), startsOn: "2026-02-01" });

    const { members } = await listTeam(database, owner);
    expect(members.find((person) => person.userId === member.userId)).toMatchObject({
      hourlyRate: euros(12000),
      rates: [{ hourlyRate: euros(12000), startsOn: "2026-02-01" }],
    });
    expect(members.find((person) => person.userId === owner.userId)).toMatchObject({ hourlyRate: null, rates: [] });
  });

  it("cannot be set by a member", async () => {
    const { owner, member } = await workspaceWithProject();

    await expect(addMemberRate(database, member, owner.userId, { hourlyRate: euros(12000) })).rejects.toThrow(Forbidden);
  });

  it("is refused for someone outside the workspace", async () => {
    const { owner } = await workspaceWithProject();
    const other = await workspaceWithProject();

    await expect(addMemberRate(database, owner, other.member.userId, { hourlyRate: euros(12000) })).rejects.toThrow(MemberNotFound);
  });

  it("is in the workspace's default currency", async () => {
    const { owner, member } = await workspaceWithProject();

    await expect(
      addMemberRate(database, owner, member.userId, { hourlyRate: { amount: 12000, currency: "USD" } }),
    ).rejects.toThrow(InvalidInput);
  });

  it("writes an audit record", async () => {
    const { owner, member } = await workspaceWithProject();

    await addMemberRate(database, owner, member.userId, { hourlyRate: euros(12000), startsOn: "2026-02-01" });

    const [record] = await auditOf(owner, "member.rate_added");
    expect(record).toMatchObject({
      actorUserId: owner.userId,
      before: null,
      after: { userId: member.userId, startsOn: "2026-02-01", hourlyRate: euros(12000), entriesWithNewRate: [] },
    });
  });
});

describe("the rate of an entry on a project billing by person", () => {
  it("is the person's default rate from its start date, and the project rate before it", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12000), startsOn: "2026-06-01" });

    await log(colleague, project.id, "2026-05-31");
    await log(colleague, project.id, "2026-06-01");

    expect(await ratesOf(colleague)).toEqual({ "2026-05-31": 9000, "2026-06-01": 12000 });
  });

  it("is not shown to the member whose time it is", async () => {
    const { owner, member, project } = await workspaceWithProject();
    await addMemberRate(database, owner, member.userId, { hourlyRate: euros(12000), startsOn: "2026-06-01" });

    const entry = await log(member, project.id, "2026-06-01");

    expect(entry.hourlyRate).toBeUndefined();
  });

  it("is the task rate when the task has one", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    const task = await addTask(database, owner, { name: "Design", billable: true });
    await changeProjectTasks(database, owner, project.id, [task.id]);
    await addTaskRate(database, owner, project.id, task.id, { hourlyRate: euros(15000), startsOn: "2026-01-01" });
    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12000), startsOn: "2026-01-01" });

    await log(colleague, project.id, "2026-06-01", task.id);

    expect(await ratesOf(colleague)).toEqual({ "2026-06-01": 15000 });
  });

  it("is the project rate for a person without a default rate", async () => {
    const { owner, project } = await workspaceWithProject();

    await log(owner, project.id, "2026-06-01");

    expect(await ratesOf(owner)).toEqual({ "2026-06-01": 9000 });
  });

  it("is the same number on a client in another currency", async () => {
    const { owner, colleague, project } = await workspaceWithProject({ currency: "JPY" });
    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12050), startsOn: "2026-01-01" });

    const running = await startTimer(database, colleague, { projectId: project.id, date: "2026-06-01" });

    expect(running.hourlyRate).toEqual({ amount: 121, currency: "JPY" });
  });

  it("is the project rate on a project billing at the project rate", async () => {
    const { owner, colleague, project } = await workspaceWithProject({ billingMode: "project" });
    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12000), startsOn: "2026-01-01" });

    await log(colleague, project.id, "2026-06-01");

    expect(await ratesOf(colleague)).toEqual({ "2026-06-01": 9000 });
  });
});

describe("a new default rate", () => {
  it("gives the person's unbilled time from its start date the new rate, and leaves invoiced and earlier time alone", async () => {
    const { owner, client, project } = await workspaceWithProject();
    await log(owner, project.id, "2026-06-10");
    await createDraftInvoice(database, owner, { clientId: client.id, from: "2026-06-01", to: "2026-06-30" });
    await log(owner, project.id, "2026-05-20");
    await log(owner, project.id, "2026-06-20");

    await addMemberRate(database, owner, owner.userId, { hourlyRate: euros(12000), startsOn: "2026-06-01" });

    expect(await ratesOf(owner)).toEqual({
      "2026-05-20": 9000,
      "2026-06-10 invoiced": 9000,
      "2026-06-20": 12000,
    });
    const [record] = await auditOf(owner, "member.rate_added");
    expect(record!.after).toMatchObject({ entriesWithNewRate: [{ date: "2026-06-20", previousHourlyRate: euros(9000) }] });
  });

  it("leaves the time of other people and of projects billing at the project rate alone", async () => {
    const { owner, colleague, client, project } = await workspaceWithProject();
    const atProjectRate = await addProject(database, owner, {
      clientId: client.id,
      name: "Support",
      hourlyRate: euros(7000),
      startsOn: "2026-01-01",
    });
    await log(owner, project.id, "2026-06-20");
    await log(colleague, project.id, "2026-06-20");
    await log(colleague, atProjectRate.id, "2026-06-21");

    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12000), startsOn: "2026-06-01" });

    expect(await ratesOf(owner)).toEqual({ "2026-06-20": 9000 });
    expect(await ratesOf(colleague)).toEqual({ "2026-06-20": 12000, "2026-06-21": 7000 });
  });

  it("does not change time covered by a later default rate", async () => {
    const { owner, project } = await workspaceWithProject();
    await addMemberRate(database, owner, owner.userId, { hourlyRate: euros(15000), startsOn: "2026-07-01" });
    await log(owner, project.id, "2026-06-20");
    await log(owner, project.id, "2026-07-20");

    await addMemberRate(database, owner, owner.userId, { hourlyRate: euros(12000), startsOn: "2026-06-01" });

    expect(await ratesOf(owner)).toEqual({ "2026-06-20": 12000, "2026-07-20": 15000 });
  });
});

describe("a change of billing mode", () => {
  it("to by person gives unbilled time the person's rate, and leaves invoiced time alone", async () => {
    const { owner, client, project } = await workspaceWithProject({ billingMode: "project" });
    await addMemberRate(database, owner, owner.userId, { hourlyRate: euros(12000), startsOn: "2026-06-01" });
    await log(owner, project.id, "2026-06-10");
    await createDraftInvoice(database, owner, { clientId: client.id, from: "2026-06-01", to: "2026-06-15" });
    await log(owner, project.id, "2026-05-20");
    await log(owner, project.id, "2026-06-20");

    const changed = await changeProjectBillingMode(database, owner, project.id, { billingMode: "person" });

    expect(changed.billingMode).toBe("person");
    expect(await ratesOf(owner)).toEqual({
      "2026-05-20": 9000,
      "2026-06-10 invoiced": 9000,
      "2026-06-20": 12000,
    });
  });

  it("back to the project rate gives unbilled time the project rate", async () => {
    const { owner, project } = await workspaceWithProject();
    await addMemberRate(database, owner, owner.userId, { hourlyRate: euros(12000), startsOn: "2026-06-01" });
    await log(owner, project.id, "2026-06-20");

    await changeProjectBillingMode(database, owner, project.id, { billingMode: "project" });

    expect(await ratesOf(owner)).toEqual({ "2026-06-20": 9000 });
    const record = (await auditOf(owner, "project.billing_mode_changed")).at(-1);
    expect(record).toMatchObject({
      subjectId: project.id,
      before: { billingMode: "person" },
      after: { billingMode: "project", entriesWithNewRate: [{ date: "2026-06-20", previousHourlyRate: euros(12000) }] },
    });
  });

  it("cannot be made by a member", async () => {
    const { member, project } = await workspaceWithProject();

    await expect(changeProjectBillingMode(database, member, project.id, { billingMode: "project" })).rejects.toThrow(Forbidden);
  });

  it("refuses a mode that does not exist", async () => {
    const { owner, project } = await workspaceWithProject();

    await expect(
      changeProjectBillingMode(database, owner, project.id, { billingMode: "task" as "person" }),
    ).rejects.toThrow(InvalidInput);
  });
});


describe("an entry changed on a project billing by person", () => {
  it("gets the person's rate on a new date their default rate covers, and the project rate on a date before it", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12000), startsOn: "2026-06-01" });
    const entry = await log(colleague, project.id, "2026-05-20");

    const moved = await changeTimeEntry(database, colleague, entry.id, { projectId: project.id, date: "2026-06-10", duration: "1" });
    expect(moved.hourlyRate).toEqual(euros(12000));

    const movedBack = await changeTimeEntry(database, colleague, entry.id, { projectId: project.id, date: "2026-05-20", duration: "1" });
    expect(movedBack.hourlyRate).toEqual(euros(9000));
  });

  it("gets the person's rate when it moves onto the project from one billing at the project rate", async () => {
    const { owner, colleague, client, project } = await workspaceWithProject();
    const atProjectRate = await addProject(database, owner, { clientId: client.id, name: "Support", hourlyRate: euros(7000), startsOn: "2026-01-01" });
    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12000), startsOn: "2026-01-01" });
    const entry = await log(colleague, atProjectRate.id, "2026-06-10");
    expect(entry.hourlyRate).toEqual(euros(7000));

    const moved = await changeTimeEntry(database, colleague, entry.id, { projectId: project.id, date: "2026-06-10", duration: "1" });

    expect(moved.hourlyRate).toEqual(euros(12000));
  });

  it("gets the task rate when it is given a task with a rate, and the person's rate when the task is taken off", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    const task = await addTask(database, owner, { name: "Design", billable: true });
    await changeProjectTasks(database, owner, project.id, [task.id]);
    await addTaskRate(database, owner, project.id, task.id, { hourlyRate: euros(15000), startsOn: "2026-01-01" });
    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12000), startsOn: "2026-01-01" });
    const entry = await log(colleague, project.id, "2026-06-10");

    const onTask = await changeTimeEntry(database, colleague, entry.id, { projectId: project.id, taskId: task.id, date: "2026-06-10", duration: "1" });
    expect(onTask.hourlyRate).toEqual(euros(15000));

    const offTask = await changeTimeEntry(database, colleague, entry.id, { projectId: project.id, date: "2026-06-10", duration: "1" });
    expect(offTask.hourlyRate).toEqual(euros(12000));
  });
});

describe("a new project rate on a project billing by person", () => {
  it("leaves time at a person's default rate alone and gives time of people without one the new rate", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12000), startsOn: "2026-06-01" });
    await log(colleague, project.id, "2026-06-10");
    await log(owner, project.id, "2026-06-10");

    await addProjectRate(database, owner, project.id, { hourlyRate: euros(10000), startsOn: "2026-06-01" });

    expect(await ratesOf(colleague)).toEqual({ "2026-06-10": 12000 });
    expect(await ratesOf(owner)).toEqual({ "2026-06-10": 10000 });
  });
});

describe("a new task rate on a project billing by person", () => {
  it("gives the task's time from its start date the task rate, and leaves earlier time at the person's rate", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    const task = await addTask(database, owner, { name: "Design", billable: true });
    await changeProjectTasks(database, owner, project.id, [task.id]);
    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12000), startsOn: "2026-01-01" });
    await log(colleague, project.id, "2026-05-10", task.id);
    await log(colleague, project.id, "2026-06-10", task.id);

    await addTaskRate(database, owner, project.id, task.id, { hourlyRate: euros(15000), startsOn: "2026-06-01" });

    expect(await ratesOf(colleague)).toEqual({ "2026-05-10": 12000, "2026-06-10": 15000 });
  });
});

describe("time released from a deleted draft on a project billing by person", () => {
  it("gets the person's default rate again", async () => {
    const { owner, colleague, client, project } = await workspaceWithProject({ billingMode: "project" });
    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12000), startsOn: "2026-01-01" });
    await log(colleague, project.id, "2026-06-10");
    const draft = await createDraftInvoice(database, owner, { clientId: client.id, from: "2026-06-01", to: "2026-06-30" });
    await changeProjectBillingMode(database, owner, project.id, { billingMode: "person" });
    expect(await ratesOf(colleague)).toEqual({ "2026-06-10 invoiced": 9000 });

    await deleteDraftInvoice(database, owner, draft.id);

    expect(await ratesOf(colleague)).toEqual({ "2026-06-10": 12000 });
  });
});
