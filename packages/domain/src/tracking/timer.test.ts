import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, inWorkspace, timeEntries } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity, type Actor } from "../identity/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { addTask } from "./add-task";
import { archiveTask } from "./archive-task";
import { changeProjectTasks } from "./change-project-tasks";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addTimeEntry } from "./add-time-entry";
import { changeTimeEntry } from "./change-time-entry";
import { changeTimer } from "./change-timer";
import { deleteTimeEntry } from "./delete-time-entry";
import { getTimer } from "./get-timer";
import { listTimeEntries } from "./list-time-entries";
import { NoRunningTimer } from "./no-running-timer";
import { resumeTimer } from "./resume-timer";
import { startTimer } from "./start-timer";
import { stopTimer } from "./stop-timer";
import { TimeEntryNotFound } from "./time-entry-not-found";
import { TimeEntryNotResumable } from "./time-entry-not-resumable";
import { TimeEntryOnInvoice } from "./time-entry-on-invoice";
import { TimeEntryRunning } from "./time-entry-running";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const address = { street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

function signUp() {
  return identity
    .signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })
    .then(({ actor }) => actor);
}

async function projectOf(actor: Actor, name = "Website") {
  const client = await addClient(database, actor, { name: "Acme", ...address });
  return addProject(database, actor, { clientId: client.id, name, hourlyRate: { amount: 9550, currency: "EUR" } });
}

const at = (time: string) => new Date(time);

describe("startTimer", () => {
  it("adds a running entry on a project with the date the browser sends, a start time and no duration", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);

    const running = await startTimer(
      database,
      actor,
      { projectId: project.id, date: "2026-12-04", note: "Kick-off" },
      at("2026-12-04T09:00:00Z"),
    );

    expect(running).toEqual({
      id: expect.any(String),
      date: "2026-12-04",
      durationMinutes: null,
      minutesBeforeRun: 0,
      startsAt: "2026-12-04T09:00:00.000Z",
      note: "Kick-off",
      person: { id: actor.userId, name: expect.any(String) },
      project: { id: project.id, name: "Website", client: project.client },
      hourlyRate: { amount: 9550, currency: "EUR" },
      task: null,
      onInvoice: false,
      invoicedElsewhere: null,
      source: "web",
      sourceApp: null,
    });
    expect(await listTimeEntries(database, actor)).toEqual([{ date: "2026-12-04", totalMinutes: 0, entries: [running] }]);
  });
});

describe("the task of a timer", () => {
  async function projectWithTasks(actor: Actor) {
    const project = await projectOf(actor);
    const design = await addTask(database, actor, { name: "Design", billable: true });
    const meeting = await addTask(database, actor, { name: "Meeting", billable: false });
    await changeProjectTasks(database, actor, project.id, [design.id, meeting.id]);
    return { project, design, meeting };
  }

  it("is a task available on the project, shown with the running entry", async () => {
    const actor = await signUp();
    const { project, meeting } = await projectWithTasks(actor);

    const running = await startTimer(database, actor, { projectId: project.id, taskId: meeting.id, date: "2026-12-04" });

    expect(running.task).toEqual({ id: meeting.id, name: "Meeting", billable: false, archived: false });
    expect(await getTimer(database, actor)).toEqual(running);
  });

  it("refuses a task of the workspace that is not available on the project, and leaves the running timer alone", async () => {
    const actor = await signUp();
    const { project } = await projectWithTasks(actor);
    const support = await addTask(database, actor, { name: "Support", billable: true });
    const running = await startTimer(database, actor, { projectId: project.id, date: "2026-12-04" });

    expect(
      await invalidFieldsOf(startTimer(database, actor, { projectId: project.id, taskId: support.id, date: "2026-12-04" })),
    ).toEqual({ taskId: "Choose a task that is available on this project." });
    expect(await getTimer(database, actor)).toEqual(running);
  });

  it("refuses an archived task", async () => {
    const actor = await signUp();
    const { project, design } = await projectWithTasks(actor);
    await archiveTask(database, actor, design.id);

    expect(
      await invalidFieldsOf(startTimer(database, actor, { projectId: project.id, taskId: design.id, date: "2026-12-04" })),
    ).toEqual({ taskId: "This task is archived and can no longer be chosen." });
    expect(await getTimer(database, actor)).toBeNull();
  });

  it("refuses a task of another workspace", async () => {
    const { design } = await projectWithTasks(await signUp());
    const actor = await signUp();
    const project = await projectOf(actor);

    expect(
      await invalidFieldsOf(startTimer(database, actor, { projectId: project.id, taskId: design.id, date: "2026-12-04" })),
    ).toEqual({ taskId: "Choose a task that is available on this project." });
  });
});

describe("one running timer per member", () => {
  it("stops the running timer when another one starts", async () => {
    const actor = await signUp();
    const website = await projectOf(actor);
    const intranet = await projectOf(actor, "Intranet");
    const first = await startTimer(database, actor, { projectId: website.id, date: "2026-12-04" }, at("2026-12-04T09:00:00Z"));

    const second = await startTimer(database, actor, { projectId: intranet.id, date: "2026-12-04" }, at("2026-12-04T10:15:00Z"));

    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    expect(entries).toEqual([
      { ...first, durationMinutes: 75 },
      second,
    ]);
    expect(second).toMatchObject({ durationMinutes: null, startsAt: "2026-12-04T10:15:00.000Z" });
  });

  it("leaves one timer running when two start at the same time", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);

    const started = await Promise.all(
      ["first", "second"].map((note) => startTimer(database, actor, { projectId: project.id, date: "2026-12-04", note })),
    );

    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    expect(entries.map((entry) => entry.id).sort()).toEqual(started.map((entry) => entry.id).sort());
    expect(entries.filter((entry) => entry.durationMinutes === null)).toHaveLength(1);
    expect(entries.filter((entry) => entry.durationMinutes === 1)).toHaveLength(1);
  });

  it("is a rule of the database, which refuses a second running entry of a member", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const running = await startTimer(database, actor, { projectId: project.id, date: "2026-12-04" });
    const secondRunningEntry = {
      workspaceId: actor.workspaceId,
      userId: actor.userId,
      projectId: project.id,
      date: "2026-12-04",
      startsAt: new Date(),
      hourlyRateAmount: 9550,
      hourlyRateCurrency: "EUR",
    };

    await expect(
      inWorkspace(database, actor.workspaceId, (transaction) => transaction.insert(timeEntries).values(secondRunningEntry)),
    ).rejects.toMatchObject({ cause: { constraint_name: "time_entries_one_running_per_member_index" } });
    expect(await getTimer(database, actor)).toEqual(running);
  });

  it("is a rule of the database that an entry without a duration has a start time and no end time", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const withoutDuration = {
      workspaceId: actor.workspaceId,
      userId: actor.userId,
      projectId: project.id,
      date: "2026-12-04",
      hourlyRateAmount: 9550,
      hourlyRateCurrency: "EUR",
    };

    for (const times of [{}, { startsAt: at("2026-12-04T09:00:00Z"), endsAt: at("2026-12-04T10:00:00Z") }]) {
      await expect(
        inWorkspace(database, actor.workspaceId, (transaction) =>
          transaction.insert(timeEntries).values({ ...withoutDuration, ...times }),
        ),
      ).rejects.toMatchObject({ cause: { constraint_name: "time_entries_running_check" } });
    }
  });

  it("does not stop the timer of another member", async () => {
    const ours = await signUp();
    const theirs = await signUp();
    await startTimer(database, theirs, { projectId: (await projectOf(theirs)).id, date: "2026-12-04" });

    await startTimer(database, ours, { projectId: (await projectOf(ours)).id, date: "2026-12-04" });

    const [theirEntry] = (await listTimeEntries(database, theirs)).flatMap((day) => day.entries);
    expect(theirEntry!.durationMinutes).toBeNull();
  });
});

describe("stopTimer", () => {
  async function runFrom(startsAt: string, stopsAt: string, date = "2026-12-04") {
    const actor = await signUp();
    const project = await projectOf(actor);
    const started = await startTimer(database, actor, { projectId: project.id, date }, at(startsAt));
    const stopped = await stopTimer(database, actor, at(stopsAt));
    return { actor, started, stopped };
  }

  it("sets the duration to the elapsed time and keeps the entry and its start time", async () => {
    const { actor, started, stopped } = await runFrom("2026-12-04T09:00:00Z", "2026-12-04T10:30:00Z");

    expect(stopped).toEqual({ ...started, durationMinutes: 90 });
    expect(await listTimeEntries(database, actor)).toEqual([{ date: "2026-12-04", totalMinutes: 90, entries: [stopped] }]);
  });

  it.each([
    ["09:10:29.999", 10],
    ["09:10:30", 11],
    ["09:10:59", 11],
    ["09:11:00", 11],
  ])("rounds the elapsed time half up to whole minutes, so a stop at %s gives %i minutes", async (time, minutes) => {
    const { stopped } = await runFrom("2026-12-04T09:00:00Z", `2026-12-04T${time}Z`);

    expect(stopped.durationMinutes).toBe(minutes);
  });

  it.each([
    ["2026-12-04T09:00:01Z", "one second"],
    ["2026-12-04T09:00:29Z", "29 seconds"],
  ])("records at least one minute when stopped after %s (%s)", async (stopsAt) => {
    const { stopped } = await runFrom("2026-12-04T09:00:00Z", stopsAt);

    expect(stopped.durationMinutes).toBe(1);
  });

  it.each([
    ["2026-12-05T09:00:00Z", 1440],
    ["2026-12-05T09:00:31Z", 1440],
    ["2026-12-07T15:00:00Z", 1440],
    ["2026-12-05T08:59:00Z", 1439],
  ])("records at most 24 hours, so a stop at %s gives %i minutes", async (stopsAt, minutes) => {
    const { stopped } = await runFrom("2026-12-04T09:00:00Z", stopsAt);

    expect(stopped.durationMinutes).toBe(minutes);
  });

  it("keeps the date the timer started on when it runs past midnight", async () => {
    const { stopped } = await runFrom("2026-12-04T22:30:00Z", "2026-12-05T00:45:00Z", "2026-12-04");

    expect(stopped).toMatchObject({ date: "2026-12-04", durationMinutes: 135 });
  });

  it("refuses when no timer runs", async () => {
    await expect(stopTimer(database, await signUp())).rejects.toThrow(NoRunningTimer);
  });

  it("refuses a second stop of the same timer", async () => {
    const { actor } = await runFrom("2026-12-04T09:00:00Z", "2026-12-04T10:00:00Z");

    await expect(stopTimer(database, actor, at("2026-12-04T11:00:00Z"))).rejects.toThrow(NoRunningTimer);
  });
});

describe("the audit log of a timer", () => {
  it("records the start, the stop by another start and a plain stop, with the values before and after", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const valuesOf = (date: string, startsAt: string, endsAt: string | null, durationMinutes: number | null) => ({
      userId: actor.userId,
      projectId: project.id,
      taskId: null,
      date,
      durationMinutes,
      minutesBeforeRun: 0,
      note: null,
      startsAt,
      endsAt,
      hourlyRate: { amount: 9550, currency: "EUR" },
    });
    const first = await startTimer(database, actor, { projectId: project.id, date: "2026-12-04" }, at("2026-12-04T09:00:00Z"));
    const second = await startTimer(database, actor, { projectId: project.id, date: "2026-12-04" }, at("2026-12-04T10:00:00Z"));
    await stopTimer(database, actor, at("2026-12-04T10:20:00Z"));

    const recordsOf = async (entryId: string) =>
      (await listAuditRecords(database, actor, entryId)).map(({ action, actorUserId, before, after }) => ({
        action,
        actorUserId,
        before,
        after,
      }));

    expect(await recordsOf(first.id)).toEqual([
      {
        action: "time_entry.timer_started",
        actorUserId: actor.userId,
        before: null,
        after: valuesOf("2026-12-04", "2026-12-04T09:00:00.000Z", null, null),
      },
      {
        action: "time_entry.timer_stopped",
        actorUserId: actor.userId,
        before: valuesOf("2026-12-04", "2026-12-04T09:00:00.000Z", null, null),
        after: valuesOf("2026-12-04", "2026-12-04T09:00:00.000Z", "2026-12-04T10:00:00.000Z", 60),
      },
    ]);
    expect((await recordsOf(second.id)).map((record) => [record.action, record.after])).toEqual([
      ["time_entry.timer_started", valuesOf("2026-12-04", "2026-12-04T10:00:00.000Z", null, null)],
      ["time_entry.timer_stopped", valuesOf("2026-12-04", "2026-12-04T10:00:00.000Z", "2026-12-04T10:20:00.000Z", 20)],
    ]);
  });
});

describe("resumeTimer", () => {
  async function stoppedEntry(actor: Actor, date = "2026-12-04") {
    const project = await projectOf(actor);
    await startTimer(database, actor, { projectId: project.id, date }, at(`${date}T09:00:00Z`));
    return stopTimer(database, actor, at(`${date}T10:00:00Z`));
  }

  it("runs an entry of today again and adds the minutes of the new run to it when it stops", async () => {
    const actor = await signUp();
    const entry = await stoppedEntry(actor);

    const running = await resumeTimer(database, actor, entry.id, { today: "2026-12-04" }, at("2026-12-04T13:00:00Z"));

    expect(running).toEqual({ ...entry, durationMinutes: null, minutesBeforeRun: 60, startsAt: "2026-12-04T13:00:00.000Z" });
    expect(await getTimer(database, actor)).toEqual(running);
    const stopped = await stopTimer(database, actor, at("2026-12-04T13:20:00Z"));
    expect(stopped).toEqual({ ...running, durationMinutes: 80, minutesBeforeRun: 0 });
  });

  it("resumes an entry that was added with a duration", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const added = await addTimeEntry(database, actor, { projectId: project.id, date: "2026-12-04", duration: "1:30" });

    await resumeTimer(database, actor, added.id, { today: "2026-12-04" }, at("2026-12-04T13:00:00Z"));
    const stopped = await stopTimer(database, actor, at("2026-12-04T13:30:00Z"));

    expect(stopped).toMatchObject({ id: added.id, durationMinutes: 120, startsAt: "2026-12-04T13:00:00.000Z" });
  });

  it.each([
    ["2026-12-04T13:00:10Z", 61],
    ["2026-12-04T13:10:30Z", 71],
    ["2026-12-04T13:10:29Z", 70],
  ])("rounds the new run as a stop does, so a stop at %s gives %i minutes", async (stopsAt, minutes) => {
    const actor = await signUp();
    const entry = await stoppedEntry(actor);

    await resumeTimer(database, actor, entry.id, { today: "2026-12-04" }, at("2026-12-04T13:00:00Z"));

    expect((await stopTimer(database, actor, at(stopsAt))).durationMinutes).toBe(minutes);
  });

  it.each([
    ["2026-12-05T12:01:00Z", 1440],
    ["2026-12-07T13:00:00Z", 1440],
    ["2026-12-05T11:59:00Z", 1439],
  ])("keeps the entry at most 24 hours, so a stop at %s gives %i minutes", async (stopsAt, minutes) => {
    const actor = await signUp();
    const entry = await stoppedEntry(actor);

    await resumeTimer(database, actor, entry.id, { today: "2026-12-04" }, at("2026-12-04T13:00:00Z"));

    expect((await stopTimer(database, actor, at(stopsAt))).durationMinutes).toBe(minutes);
  });

  it("stops the timer that runs first, as starting does", async () => {
    const actor = await signUp();
    const entry = await stoppedEntry(actor);
    const other = await startTimer(
      database,
      actor,
      { projectId: entry.project.id, date: "2026-12-04" },
      at("2026-12-04T11:00:00Z"),
    );

    const resumed = await resumeTimer(database, actor, entry.id, { today: "2026-12-04" }, at("2026-12-04T11:45:00Z"));

    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    expect(entries).toEqual([resumed, { ...other, durationMinutes: 45 }]);
    expect(await getTimer(database, actor)).toEqual(resumed);
  });

  it("refuses an entry of another day, and leaves the running timer alone", async () => {
    const actor = await signUp();
    const entry = await stoppedEntry(actor, "2026-12-03");
    const running = await startTimer(database, actor, { projectId: entry.project.id, date: "2026-12-04" });

    await expect(resumeTimer(database, actor, entry.id, { today: "2026-12-04" })).rejects.toThrow(TimeEntryNotResumable);
    expect(await getTimer(database, actor)).toEqual(running);
  });

  it("refuses an entry that has 24 hours already", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const full = await addTimeEntry(database, actor, { projectId: project.id, date: "2026-12-04", duration: "24:00" });

    await expect(resumeTimer(database, actor, full.id, { today: "2026-12-04" })).rejects.toThrow(TimeEntryNotResumable);
    expect(await getTimer(database, actor)).toBeNull();
  });

  it("refuses the entry that runs", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const running = await startTimer(database, actor, { projectId: project.id, date: "2026-12-04" });

    await expect(resumeTimer(database, actor, running.id, { today: "2026-12-04" })).rejects.toThrow(TimeEntryNotResumable);
    expect(await getTimer(database, actor)).toEqual(running);
  });

  it("refuses an entry on an invoice", async () => {
    const actor = await signUp();
    const entry = await stoppedEntry(actor);
    await createDraftInvoice(database, actor, { clientId: entry.project.client.id, from: "2026-12-01", to: "2026-12-31" });

    await expect(resumeTimer(database, actor, entry.id, { today: "2026-12-04" })).rejects.toThrow(TimeEntryOnInvoice);
    expect(await getTimer(database, actor)).toBeNull();
  });

  it("refuses an entry of another member or workspace, and an id that is no entry", async () => {
    const entry = await stoppedEntry(await signUp());
    const actor = await signUp();

    for (const id of [entry.id, randomUUID(), "not-an-id"]) {
      await expect(resumeTimer(database, actor, id, { today: "2026-12-04" })).rejects.toThrow(TimeEntryNotFound);
    }
  });

  it("needs today's date", async () => {
    const actor = await signUp();
    const entry = await stoppedEntry(actor);

    expect(await invalidFieldsOf(resumeTimer(database, actor, entry.id, { today: "today" }))).toEqual({
      today: "Send today's date, such as 2026-12-04.",
    });
  });

  it("writes an audit record with the entry before and after", async () => {
    const actor = await signUp();
    const entry = await stoppedEntry(actor);

    await resumeTimer(database, actor, entry.id, { today: "2026-12-04" }, at("2026-12-04T13:00:00Z"));

    const [, , resumed] = await listAuditRecords(database, actor, entry.id);
    expect(resumed).toMatchObject({
      action: "time_entry.timer_resumed",
      actorUserId: actor.userId,
      before: { durationMinutes: 60, startsAt: "2026-12-04T09:00:00.000Z", endsAt: "2026-12-04T10:00:00.000Z" },
      after: { durationMinutes: null, minutesBeforeRun: 60, startsAt: "2026-12-04T13:00:00.000Z", endsAt: null },
    });
  });

  it("counts the minutes the entry had in the total of its day while it runs", async () => {
    const actor = await signUp();
    const entry = await stoppedEntry(actor);

    await resumeTimer(database, actor, entry.id, { today: "2026-12-04" });

    expect(await listTimeEntries(database, actor)).toMatchObject([{ date: "2026-12-04", totalMinutes: 60 }]);
  });

  it("leaves one timer running when a resume and a start happen at the same time", async () => {
    const actor = await signUp();
    const entry = await stoppedEntry(actor);

    await Promise.all([
      resumeTimer(database, actor, entry.id, { today: "2026-12-04" }),
      startTimer(database, actor, { projectId: entry.project.id, date: "2026-12-04" }),
    ]);

    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    expect(entries).toHaveLength(2);
    expect(entries.filter((running) => running.durationMinutes === null)).toHaveLength(1);
  });
});

describe("getTimer", () => {
  it("shows the running entry of the member, and nothing once it stops", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    expect(await getTimer(database, actor)).toBeNull();

    const running = await startTimer(database, actor, { projectId: project.id, date: "2026-12-04" });

    expect(await getTimer(database, actor)).toEqual(running);
    expect(await getTimer(database, await signUp())).toBeNull();
    await stopTimer(database, actor);
    expect(await getTimer(database, actor)).toBeNull();
  });
});

describe("changeTimer", () => {
  it("changes the project, task and note of the running entry, and keeps it running", async () => {
    const actor = await signUp();
    const website = await projectOf(actor);
    const intranet = await addProject(database, actor, {
      clientId: website.client.id,
      name: "Intranet",
      hourlyRate: { amount: 12000, currency: "EUR" },
    });
    const design = await addTask(database, actor, { name: "Design", billable: true });
    await changeProjectTasks(database, actor, intranet.id, [design.id]);
    const running = await startTimer(database, actor, { projectId: website.id, date: "2026-12-04", note: "Kick-off" });

    const changed = await changeTimer(database, actor, { projectId: intranet.id, taskId: design.id, note: "Wireframes" });

    expect(changed).toEqual({
      ...running,
      note: "Wireframes",
      project: { id: intranet.id, name: "Intranet", client: website.client },
      hourlyRate: { amount: 12000, currency: "EUR" },
      task: design,
    });
    expect(await getTimer(database, actor)).toEqual(changed);
  });

  it("keeps the minutes of a resumed entry", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const added = await addTimeEntry(database, actor, { projectId: project.id, date: "2026-12-04", duration: "1:00" });
    await resumeTimer(database, actor, added.id, { today: "2026-12-04" }, at("2026-12-04T13:00:00Z"));

    await changeTimer(database, actor, { projectId: project.id, note: "Review" });

    expect(await stopTimer(database, actor, at("2026-12-04T13:30:00Z"))).toMatchObject({ durationMinutes: 90, note: "Review" });
  });

  it("refuses a task that is not available on the project, and an unknown project", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const support = await addTask(database, actor, { name: "Support", billable: true });
    const running = await startTimer(database, actor, { projectId: project.id, date: "2026-12-04" });

    expect(await invalidFieldsOf(changeTimer(database, actor, { projectId: project.id, taskId: support.id }))).toEqual({
      taskId: "Choose a task that is available on this project.",
    });
    expect(await invalidFieldsOf(changeTimer(database, actor, { projectId: randomUUID() }))).toEqual({
      projectId: "A time entry needs a project.",
    });
    expect(await getTimer(database, actor)).toEqual(running);
  });

  it("refuses when no timer runs", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);

    await expect(changeTimer(database, actor, { projectId: project.id })).rejects.toThrow(NoRunningTimer);
  });

  it("writes an audit record of the change", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const running = await startTimer(database, actor, { projectId: project.id, date: "2026-12-04" });

    await changeTimer(database, actor, { projectId: project.id, note: "Review" });

    const [, changed] = await listAuditRecords(database, actor, running.id);
    expect(changed).toMatchObject({
      action: "time_entry.changed",
      before: { note: null, durationMinutes: null },
      after: { note: "Review", durationMinutes: null },
    });
  });
});

describe("a running entry", () => {
  it("cannot be given a duration by changing it, so it stays running", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const running = await startTimer(database, actor, { projectId: project.id, date: "2026-12-04" });

    await expect(
      changeTimeEntry(database, actor, running.id, { projectId: project.id, date: "2026-12-04", duration: "1" }),
    ).rejects.toThrow(TimeEntryRunning);
    expect(await getTimer(database, actor)).toEqual(running);
  });

  it("can be deleted after a resume, which deletes the entry with the minutes it had", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const added = await addTimeEntry(database, actor, { projectId: project.id, date: "2026-12-04", duration: "1:00" });
    await resumeTimer(database, actor, added.id, { today: "2026-12-04" });

    await deleteTimeEntry(database, actor, added.id);

    expect(await getTimer(database, actor)).toBeNull();
    expect(await listTimeEntries(database, actor)).toEqual([]);
  });

  it("can be deleted, which leaves no timer running", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const running = await startTimer(database, actor, { projectId: project.id, date: "2026-12-04" });

    await deleteTimeEntry(database, actor, running.id);

    expect(await getTimer(database, actor)).toBeNull();
    expect(await listTimeEntries(database, actor)).toEqual([]);
  });
});
