import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity, type Actor } from "../identity/identity";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addProjectRate } from "./add-project-rate";
import { addTask } from "./add-task";
import { addTaskRate } from "./add-task-rate";
import { addTimeEntry } from "./add-time-entry";
import { archiveTask } from "./archive-task";
import { changeProjectTasks } from "./change-project-tasks";
import { changeTimeEntry } from "./change-time-entry";
import { changeTimer } from "./change-timer";
import { listAuditRecords } from "../audit/list-audit-records";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { deleteDraftInvoice } from "../billing/delete-draft-invoice";
import { InvalidInput } from "../invalid-input";
import { deleteTask } from "./delete-task";
import { ProjectNotFound } from "./project-not-found";
import { TaskNotFound } from "./task-not-found";
import { listTimeEntries } from "./list-time-entries";
import { startTimer } from "./start-timer";
import { projectsWithRates } from "../../test/admin-view";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const euros = (amount: number) => ({ amount, currency: "EUR" as const });

async function projectWithTasks() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  const client = await addClient(database, actor, {
    name: "Acme",
    street: "Keizersgracht 1",
    postalCode: "1015 CJ",
    city: "Amsterdam",
    country: "NL",
  });
  const project = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: euros(9550) });
  await addProjectRate(database, actor, project.id, { hourlyRate: euros(8000), startsOn: "2026-01-01" });
  const design = await addTask(database, actor, { name: "Design", billable: true });
  const development = await addTask(database, actor, { name: "Development", billable: true });
  await changeProjectTasks(database, actor, project.id, [design.id, development.id]);
  return { actor, client, project, design, development };
}

function log(actor: Actor, projectId: string, taskId: string | null, date: string) {
  return addTimeEntry(database, actor, { projectId, taskId, date, duration: "1" });
}

async function ratesOf(actor: Actor) {
  const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
  return Object.fromEntries(
    entries.map((entry) => [
      `${entry.date} ${entry.task?.name ?? "no task"}${entry.onInvoice ? " invoiced" : ""}`,
      entry.hourlyRate?.amount,
    ]),
  );
}

describe("a task rate on a project", () => {
  it("is copied onto an entry on that task from its start date on", async () => {
    const { actor, project, design } = await projectWithTasks();

    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });
    const entry = await log(actor, project.id, design.id, "2026-10-20");

    expect(entry.hourlyRate).toEqual(euros(11000));
  });

  it("is copied onto a timer started on its task from its start date on, and not before", async () => {
    const { actor, project, design } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });

    const before = await startTimer(database, actor, { projectId: project.id, taskId: design.id, date: "2026-09-30" });
    const from = await startTimer(database, actor, { projectId: project.id, taskId: design.id, date: "2026-10-01" });

    expect(before.hourlyRate).toEqual(euros(8000));
    expect(from.hourlyRate).toEqual(euros(11000));
  });

  it("gives a running timer on its task a rate with a start date in the past", async () => {
    const { actor, project, design } = await projectWithTasks();
    await startTimer(database, actor, { projectId: project.id, taskId: design.id, date: "2026-10-20" });

    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });

    expect(await ratesOf(actor)).toEqual({ "2026-10-20 Design": 11000 });
  });

  it("leaves entries on other tasks, without a task and before its start date on the project rate", async () => {
    const { actor, project, design, development } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });

    await log(actor, project.id, design.id, "2026-09-30");
    await log(actor, project.id, development.id, "2026-10-20");
    await log(actor, project.id, null, "2026-10-21");

    expect(await ratesOf(actor)).toEqual({
      "2026-09-30 Design": 8000,
      "2026-10-20 Development": 8000,
      "2026-10-21 no task": 8000,
    });
  });

  it("gives the uninvoiced entries on its task from its start date on the new rate, up to a later task rate", async () => {
    const { actor, client, project, design, development } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(13000), startsOn: "2026-11-01" });
    await log(actor, project.id, design.id, "2026-10-05");
    await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-10-05", to: "2026-10-05" });
    await log(actor, project.id, design.id, "2026-09-30");
    await log(actor, project.id, design.id, "2026-10-10");
    await log(actor, project.id, development.id, "2026-10-11");
    await log(actor, project.id, design.id, "2026-11-10");

    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });

    expect(await ratesOf(actor)).toEqual({
      "2026-09-30 Design": 8000,
      "2026-10-05 Design invoiced": 8000,
      "2026-10-10 Design": 11000,
      "2026-10-11 Development": 8000,
      "2026-11-10 Design": 13000,
    });
  });

  it("wins over a project rate, also one with a later start date", async () => {
    const { actor, project, design } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });
    await log(actor, project.id, design.id, "2026-10-20");
    await log(actor, project.id, null, "2026-10-20");

    await addProjectRate(database, actor, project.id, { hourlyRate: euros(9000), startsOn: "2026-10-15" });

    expect(await ratesOf(actor)).toEqual({ "2026-10-20 Design": 11000, "2026-10-20 no task": 9000 });
  });

  it("lets a project rate in the past rewrite the entries on tasks that it does not cover", async () => {
    const { actor, project, design, development } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-15" });
    await log(actor, project.id, design.id, "2026-10-05");
    await log(actor, project.id, development.id, "2026-10-20");
    await log(actor, project.id, design.id, "2026-10-25");

    await addProjectRate(database, actor, project.id, { hourlyRate: euros(9000), startsOn: "2026-10-01" });

    expect(await ratesOf(actor)).toEqual({
      "2026-10-05 Design": 9000,
      "2026-10-20 Development": 9000,
      "2026-10-25 Design": 11000,
    });
  });

  it("is copied onto an entry on a task that is not billable", async () => {
    const { actor, project, design, development } = await projectWithTasks();
    const meeting = await addTask(database, actor, { name: "Meeting", billable: false });
    await changeProjectTasks(database, actor, project.id, [design.id, development.id, meeting.id]);
    await log(actor, project.id, meeting.id, "2026-10-20");

    await addTaskRate(database, actor, project.id, meeting.id, { hourlyRate: euros(5000), startsOn: "2026-10-01" });

    expect(await ratesOf(actor)).toEqual({ "2026-10-20 Meeting": 5000 });
  });

  it("is copied onto an entry that moves onto its task, and left behind when it moves off", async () => {
    const { actor, project, design, development } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });
    const onto = await log(actor, project.id, development.id, "2026-10-20");
    const off = await log(actor, project.id, design.id, "2026-10-21");

    await changeTimeEntry(database, actor, onto.id, { projectId: project.id, taskId: design.id, date: "2026-10-20", duration: "1" });
    await changeTimeEntry(database, actor, off.id, { projectId: project.id, taskId: null, date: "2026-10-21", duration: "1" });

    expect(await ratesOf(actor)).toEqual({ "2026-10-20 Design": 11000, "2026-10-21 no task": 8000 });
  });

  it("is copied onto a running timer that moves onto its task, and left behind when it moves off", async () => {
    const { actor, project, design, development } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });
    await startTimer(database, actor, { projectId: project.id, taskId: development.id, date: "2026-10-20" });

    const onto = await changeTimer(database, actor, { projectId: project.id, taskId: design.id });
    const off = await changeTimer(database, actor, { projectId: project.id, taskId: development.id });

    expect(onto.hourlyRate).toEqual(euros(11000));
    expect(off.hourlyRate).toEqual(euros(8000));
  });

  it("replaces the task rate that starts on the same date", async () => {
    const { actor, project, design } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });
    await log(actor, project.id, design.id, "2026-10-20");

    const changed = await addTaskRate(database, actor, project.id, design.id, {
      hourlyRate: euros(12000),
      startsOn: "2026-10-01",
    });

    expect(changed.taskRates).toEqual([
      { task: { id: design.id, name: "Design" }, hourlyRate: euros(12000), startsOn: "2026-10-01" },
    ]);
    expect(await ratesOf(actor)).toEqual({ "2026-10-20 Design": 12000 });
  });

  it("shows in the project's rate history next to its project rates, the latest start date first", async () => {
    const { actor, project, design, development } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });
    await addTaskRate(database, actor, project.id, development.id, { hourlyRate: euros(10000), startsOn: "2026-11-01" });
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(12000), startsOn: "2026-12-01" });

    const [listed] = await projectsWithRates(database, actor);

    expect(listed!.rates.map((rate) => rate.startsOn)).toContain("2026-01-01");
    expect(listed!.taskRates).toEqual([
      { task: { id: design.id, name: "Design" }, hourlyRate: euros(12000), startsOn: "2026-12-01" },
      { task: { id: development.id, name: "Development" }, hourlyRate: euros(10000), startsOn: "2026-11-01" },
      { task: { id: design.id, name: "Design" }, hourlyRate: euros(11000), startsOn: "2026-10-01" },
    ]);
  });

  it("writes an audit record that lists which entries got a new rate", async () => {
    const { actor, project, design } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });
    await log(actor, project.id, design.id, "2026-09-30");
    const rewritten = await log(actor, project.id, design.id, "2026-10-20");

    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(12000), startsOn: "2026-10-01" });

    const records = (await listAuditRecords(database, actor, project.id)).filter(
      (record) => record.action === "project.task_rate_added",
    );
    expect(records.map(({ actorUserId, before, after }) => ({ actorUserId, before, after }))).toEqual([
      {
        actorUserId: actor.userId,
        before: null,
        after: { taskId: design.id, startsOn: "2026-10-01", hourlyRate: euros(11000), entriesWithNewRate: [] },
      },
      {
        actorUserId: actor.userId,
        before: { taskId: design.id, startsOn: "2026-10-01", hourlyRate: euros(11000) },
        after: {
          taskId: design.id,
          startsOn: "2026-10-01",
          hourlyRate: euros(12000),
          entriesWithNewRate: [{ id: rewritten.id, date: "2026-10-20", previousHourlyRate: euros(11000) }],
        },
      },
    ]);
    expect((await listAuditRecords(database, actor, rewritten.id)).at(-1)).toMatchObject({
      action: "time_entry.changed",
      before: { hourlyRate: euros(11000) },
      after: { hourlyRate: euros(12000) },
    });
  });

  it("is given to entries released from a deleted draft invoice", async () => {
    const { actor, client, project, design } = await projectWithTasks();
    await log(actor, project.id, design.id, "2026-10-20");
    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-10-01", to: "2026-10-31" });
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });

    await deleteDraftInvoice(database, actor, draft.id);

    expect(await ratesOf(actor)).toEqual({ "2026-10-20 Design": 11000 });
  });

  it("can only be given to a task that is available on the project", async () => {
    const { actor, project } = await projectWithTasks();
    const meeting = await addTask(database, actor, { name: "Meeting", billable: false });

    await expect(
      addTaskRate(database, actor, project.id, meeting.id, { hourlyRate: euros(5000), startsOn: "2026-10-01" }),
    ).rejects.toThrow(TaskNotFound);
  });

  it("stays with the project when its task is taken off, and no new rate can be given to that task", async () => {
    const { actor, project, design, development } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });
    await log(actor, project.id, design.id, "2026-10-20");

    await changeProjectTasks(database, actor, project.id, [development.id]);
    await addProjectRate(database, actor, project.id, { hourlyRate: euros(9000), startsOn: "2026-10-01" });

    const [listed] = await projectsWithRates(database, actor);
    expect(listed!.taskRates).toEqual([
      { task: { id: design.id, name: "Design" }, hourlyRate: euros(11000), startsOn: "2026-10-01" },
    ]);
    expect(await ratesOf(actor)).toEqual({ "2026-10-20 Design": 11000 });
    await expect(
      addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(12000), startsOn: "2026-10-01" }),
    ).rejects.toThrow(TaskNotFound);
  });

  it("can be given to an archived task on the project, whose uninvoiced entries get it", async () => {
    const { actor, project, design } = await projectWithTasks();
    await log(actor, project.id, design.id, "2026-10-20");
    await archiveTask(database, actor, design.id);

    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });

    expect(await ratesOf(actor)).toEqual({ "2026-10-20 Design": 11000 });
  });

  it("refuses a negative rate and an invalid start date", async () => {
    const { actor, project, design } = await projectWithTasks();

    await expect(
      addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(-1), startsOn: "2026-13-01" }),
    ).rejects.toThrow(InvalidInput);
  });

  it("cannot be given to a task on a project of another workspace", async () => {
    const theirs = await projectWithTasks();
    const ours = await projectWithTasks();

    await expect(
      addTaskRate(database, ours.actor, theirs.project.id, theirs.design.id, { hourlyRate: euros(1), startsOn: "2026-10-01" }),
    ).rejects.toThrow(ProjectNotFound);
    await expect(
      addTaskRate(database, ours.actor, ours.project.id, theirs.design.id, { hourlyRate: euros(1), startsOn: "2026-10-01" }),
    ).rejects.toThrow(TaskNotFound);
  });

  it("is not shown to another workspace", async () => {
    const theirs = await projectWithTasks();
    await addTaskRate(database, theirs.actor, theirs.project.id, theirs.design.id, {
      hourlyRate: euros(11000),
      startsOn: "2026-10-01",
    });
    const ours = await projectWithTasks();

    const listed = await projectsWithRates(database, ours.actor);

    expect(listed.map((project) => project.taskRates)).toEqual([[]]);
  });

  it("goes with its task when the task is deleted", async () => {
    const { actor, project, design } = await projectWithTasks();
    await addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(11000), startsOn: "2026-10-01" });

    await deleteTask(database, actor, design.id);

    const [listed] = await projectsWithRates(database, actor);
    expect(listed!.taskRates).toEqual([]);
    expect((await listAuditRecords(database, actor, design.id)).at(-1)).toMatchObject({
      action: "task.deleted",
      before: { name: "Design", taskRates: [{ projectId: project.id, startsOn: "2026-10-01", hourlyRate: euros(11000) }] },
      after: null,
    });
  });
});
