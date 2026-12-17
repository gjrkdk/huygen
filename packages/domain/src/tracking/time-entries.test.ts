import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { createIdentity, type Actor } from "../identity/identity";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addProjectRate } from "./add-project-rate";
import { changeTimeEntry } from "./change-time-entry";
import { deleteTimeEntry } from "./delete-time-entry";
import { addTimeEntry } from "./add-time-entry";
import { listTimeEntries } from "./list-time-entries";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { TimeEntryNotFound } from "./time-entry-not-found";
import { TimeEntryOnInvoice } from "./time-entry-on-invoice";
import type { Project } from "./project";
import { addTask } from "./add-task";
import { changeProjectTasks } from "./change-project-tasks";
import { archiveTask } from "./archive-task";
import { changeTask } from "./change-task";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const address = { street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

function signUp() {
  return identity
    .signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })
    .then(({ actor }) => actor);
}

async function projectOf(actor: Actor, amount = 9550) {
  const client = await addClient(database, actor, { name: "Acme", ...address });
  return addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: { amount, currency: "EUR" } });
}

function rate(actor: Actor, projectId: string, amount: number, startsOn: string) {
  return addProjectRate(database, actor, projectId, { hourlyRate: { amount, currency: "EUR" }, startsOn });
}

let ours: Actor;
let website: Project;

beforeAll(async () => {
  ours = await signUp();
  website = await projectOf(ours);
});

describe("a time entry from a start and an end", () => {
  const startAndEnd = "Enter a start and an end such as 09:00 and 10:30.";

  function attempt(time: { duration?: string; start?: string; end?: string }) {
    return invalidFieldsOf(addTimeEntry(database, ours, { projectId: website.id, date: "2026-12-04", ...time }));
  }

  it("gets the minutes from the start to the end on its date, when added or changed", async () => {
    const added = await addTimeEntry(database, ours, { projectId: website.id, date: "2026-12-04", start: "09:15", end: "10:45" });
    const changed = await changeTimeEntry(database, ours, added.id, { projectId: website.id, date: "2026-12-04", start: "13:00", end: "17:20" });

    expect(added).toMatchObject({ date: "2026-12-04", durationMinutes: 90, startsAt: null });
    expect(changed).toMatchObject({ durationMinutes: 260 });
  });

  it("needs a duration, or a start and an end, but not both", async () => {
    expect(await attempt({})).toEqual({ duration: "Give a duration, or a start and an end such as 09:00 and 10:30." });
    expect(await attempt({ duration: "1", start: "09:00", end: "10:00" })).toEqual({
      duration: "Give either a duration or a start and an end, not both.",
    });
    expect(await attempt({ duration: "1", start: "09:00" })).toEqual({
      duration: "Give either a duration or a start and an end, not both.",
    });
  });

  it("needs both a start and an end as HH:MM on the 24 hour clock, and names the one that is wrong", async () => {
    expect(await attempt({ start: "09:00" })).toEqual({ end: startAndEnd });
    expect(await attempt({ end: "10:00" })).toEqual({ start: startAndEnd });
    expect(await attempt({ start: "9:00", end: "10:00" })).toEqual({ start: startAndEnd });
    expect(await attempt({ start: "09:00", end: "25:00" })).toEqual({ end: startAndEnd });
    expect(await attempt({ start: "09:60", end: "24:00" })).toEqual({ start: startAndEnd, end: startAndEnd });
  });

  it("needs the end later than the start on the same day", async () => {
    expect(await attempt({ start: "11:00", end: "10:00" })).toEqual({ end: "The end must be later than the start." });
    expect(await attempt({ start: "10:00", end: "10:00" })).toEqual({ end: "The end must be later than the start." });
  });
});

describe("addTimeEntry", () => {
  it("adds an entry on a project with a date, a duration and a note", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);

    const entry = await addTimeEntry(database, actor, {
      projectId: project.id,
      date: "2026-12-04",
      duration: "1:30",
      note: "Kick-off meeting",
    });

    expect(entry).toEqual({
      id: expect.any(String),
      date: "2026-12-04",
      durationMinutes: 90,
      minutesBeforeRun: 0,
      startsAt: null,
      note: "Kick-off meeting",
      person: { id: actor.userId, name: expect.any(String) },
      project: { id: project.id, name: "Website", client: project.client },
      hourlyRate: { amount: 9550, currency: "EUR" },
      task: null,
      onInvoice: false,
      invoicedElsewhere: null,
      source: "web",
      sourceApp: null,
    });
    expect(await listTimeEntries(database, actor)).toEqual([
      { date: "2026-12-04", totalMinutes: 90, entries: [entry] },
    ]);
  });

  it.each([undefined, "", "   "])("stores the note %j as no note", async (note) => {
    const entry = await addTimeEntry(database, ours, { projectId: website.id, date: "2026-12-04", duration: "1", note });

    expect(entry.note).toBeNull();
  });

  it.each(["", "not-a-uuid", "00000000-0000-0000-0000-000000000000"])("refuses the project %j", async (projectId) => {
    expect(await invalidFieldsOf(addTimeEntry(database, ours, { projectId, date: "2026-12-04", duration: "1" }))).toEqual({
      projectId: "A time entry needs a project.",
    });
  });

  it("refuses a project of another workspace", async () => {
    const theirs = await projectOf(await signUp());

    expect(
      await invalidFieldsOf(addTimeEntry(database, ours, { projectId: theirs.id, date: "2026-12-04", duration: "1" })),
    ).toEqual({ projectId: "A time entry needs a project." });
  });

  it.each(["", "04-12-2026", "2026-12-4", "2026-02-30", "2026-13-01", "today"])("refuses the date %j", async (date) => {
    expect(await invalidFieldsOf(addTimeEntry(database, ours, { projectId: website.id, date, duration: "1" }))).toEqual({
      date: "A time entry needs a date, such as 2026-12-04.",
    });
  });

  it("refuses every invalid field at once, each with its own message", async () => {
    expect(await invalidFieldsOf(addTimeEntry(database, ours, { projectId: "", date: "", duration: "0" }))).toEqual({
      projectId: "A time entry needs a project.",
      date: "A time entry needs a date, such as 2026-12-04.",
      duration: "A duration must be more than zero.",
    });
  });
});

describe("the duration of a time entry", () => {
  function adding(duration: string) {
    return addTimeEntry(database, ours, { projectId: website.id, date: "2026-12-04", duration });
  }

  it.each([
    ["1:30", 90],
    ["1.5", 90],
    ["1,5", 90],
    [" 0:45 ", 45],
    ["2", 120],
    ["0.25", 15],
    ["0.33", 20],
    ["24:00", 1440],
  ])("reads %j as %i minutes", async (duration, minutes) => {
    expect((await adding(duration)).durationMinutes).toBe(minutes);
  });

  it.each(["0", "0:00", "0.0", "0.001", "-1", "-1:30", "-0.5"])("refuses the duration %j as not more than zero", async (duration) => {
    expect(await invalidFieldsOf(adding(duration))).toEqual({ duration: "A duration must be more than zero." });
  });

  it.each(["", "abc", "1:75", "1:5", "1h30", "1.5.0", "1:30:00"])("refuses the unreadable duration %j", async (duration) => {
    expect(await invalidFieldsOf(adding(duration))).toEqual({ duration: "Enter a duration such as 1:30 or 1.5." });
  });

  it.each(["24:01", "25", "100"])("refuses the duration %j as longer than a day", async (duration) => {
    expect(await invalidFieldsOf(adding(duration))).toEqual({ duration: "A duration cannot be longer than 24 hours." });
  });
});

describe("listTimeEntries", () => {
  it("groups the entries by day, newest day first, with the total per day", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const add = (date: string, duration: string, note: string) =>
      addTimeEntry(database, actor, { projectId: project.id, date, duration, note });
    await add("2026-12-03", "1:00", "first on the 3rd");
    await add("2026-12-04", "0:30", "on the 4th");
    await add("2026-11-28", "2.5", "in November");
    await add("2026-12-03", "1:45", "second on the 3rd");

    const days = await listTimeEntries(database, actor);

    expect(days.map(({ date, totalMinutes, entries }) => [date, totalMinutes, entries.map((entry) => entry.note)])).toEqual([
      ["2026-12-04", 30, ["on the 4th"]],
      ["2026-12-03", 165, ["first on the 3rd", "second on the 3rd"]],
      ["2026-11-28", 150, ["in November"]],
    ]);
  });

  it("does not show the entries of another workspace", async () => {
    const theirs = await signUp();
    await addTimeEntry(database, theirs, { projectId: (await projectOf(theirs)).id, date: "2026-12-04", duration: "1" });
    const empty = await signUp();

    expect(await listTimeEntries(database, empty)).toEqual([]);
    expect(await listTimeEntries(database, theirs)).toHaveLength(1);
  });
});

describe("the hourly rate of a time entry", () => {
  function log(actor: Actor, projectId: string, date: string) {
    return addTimeEntry(database, actor, { projectId, date, duration: "1" });
  }

  it("is copied from the project rate valid on the entry's date", async () => {
    const actor = await signUp();
    const project = await projectOf(actor, 9550);
    await rate(actor, project.id, 8000, "2026-01-01");
    await rate(actor, project.id, 12000, "2026-11-15");

    const dates = ["2026-01-01", "2026-11-14", "2026-11-15", "2999-01-01"];
    const entries = await Promise.all(dates.map((date) => log(actor, project.id, date)));

    expect(entries.map((entry) => [entry.date, entry.hourlyRate?.amount])).toEqual([
      ["2026-01-01", 8000],
      ["2026-11-14", 8000],
      ["2026-11-15", 12000],
      ["2999-01-01", 9550],
    ]);
  });

  it("is the rate with the earliest start date for a date before every rate", async () => {
    const actor = await signUp();
    const project = await projectOf(actor, 9550);
    await rate(actor, project.id, 8000, "2026-11-01");
    await rate(actor, project.id, 7000, "2026-10-01");

    const entry = await log(actor, project.id, "2026-09-30");

    expect(entry.hourlyRate).toEqual({ amount: 7000, currency: "EUR" });
  });

  it("is copied again from the rate valid on the new date when the entry's date changes", async () => {
    const actor = await signUp();
    const project = await projectOf(actor, 9550);
    await rate(actor, project.id, 8000, "2026-01-01");
    await rate(actor, project.id, 12000, "2026-11-15");
    const entry = await log(actor, project.id, "2026-11-10");

    const moved = await changeTimeEntry(database, actor, entry.id, {
      projectId: project.id,
      date: "2026-11-20",
      duration: "1",
    });

    expect(moved.hourlyRate).toEqual({ amount: 12000, currency: "EUR" });
  });

  it("is copied from the new project's rate valid on the entry's new date when the entry moves", async () => {
    const actor = await signUp();
    const wrong = await projectOf(actor, 9550);
    const right = await projectOf(actor, 9550);
    await rate(actor, right.id, 7000, "2026-01-01");
    await rate(actor, right.id, 15000, "2026-11-15");
    const entry = await log(actor, wrong.id, "2026-11-20");

    const moved = await changeTimeEntry(database, actor, entry.id, {
      projectId: right.id,
      date: "2026-11-10",
      duration: "1",
    });

    expect(moved.hourlyRate).toEqual({ amount: 7000, currency: "EUR" });
  });
});

describe("changeTimeEntry", () => {
  it("changes the date, duration and note of an entry without moving it", async () => {
    const actor = await signUp();
    const project = await projectOf(actor, 9550);
    const entry = await addTimeEntry(database, actor, {
      projectId: project.id,
      date: "2026-12-03",
      duration: "1",
      note: "Draft",
    });
    await rate(actor, project.id, 12000, "2999-01-01");

    const changed = await changeTimeEntry(database, actor, entry.id, {
      projectId: project.id,
      date: "2026-12-04",
      duration: "2:15",
      note: "",
    });

    expect(changed).toEqual({ ...entry, date: "2026-12-04", durationMinutes: 135, note: null });
    expect(await listTimeEntries(database, actor)).toEqual([
      { date: "2026-12-04", totalMinutes: 135, entries: [changed] },
    ]);
  });

  it("moves an entry to another project, which gives it that project's rate", async () => {
    const actor = await signUp();
    const wrong = await projectOf(actor, 9550);
    const right = await projectOf(actor, 12000);
    const entry = await addTimeEntry(database, actor, { projectId: wrong.id, date: "2026-12-04", duration: "1" });

    const moved = await changeTimeEntry(database, actor, entry.id, {
      projectId: right.id,
      date: "2026-12-04",
      duration: "1",
    });

    expect(moved).toEqual({
      ...entry,
      project: { id: right.id, name: right.name, client: right.client },
      hourlyRate: { amount: 12000, currency: "EUR" },
    });
  });

  it("leaves a moved entry alone when either project's rate changes afterwards", async () => {
    const actor = await signUp();
    const wrong = await projectOf(actor, 9550);
    const right = await projectOf(actor, 12000);
    const entry = await addTimeEntry(database, actor, { projectId: wrong.id, date: "2026-12-04", duration: "1" });
    const moved = await changeTimeEntry(database, actor, entry.id, {
      projectId: right.id,
      date: "2026-12-04",
      duration: "1",
    });

    await rate(actor, wrong.id, 5000, "2999-01-01");
    await rate(actor, right.id, 15000, "2999-01-01");

    expect(await listTimeEntries(database, actor)).toEqual([{ date: "2026-12-04", totalMinutes: 60, entries: [moved] }]);
  });

  it("refuses to move an entry to a project of another workspace, as if that project does not exist", async () => {
    const theirs = await projectOf(await signUp());
    const entry = await addTimeEntry(database, ours, { projectId: website.id, date: "2026-12-04", duration: "1" });

    expect(
      await invalidFieldsOf(
        changeTimeEntry(database, ours, entry.id, { projectId: theirs.id, date: "2026-12-04", duration: "1" }),
      ),
    ).toEqual({ projectId: "A time entry needs a project." });
    const listed = (await listTimeEntries(database, ours)).flatMap((day) => day.entries);
    expect(listed).toContainEqual(entry);
  });

  it("refuses an invalid duration and leaves the entry as it was", async () => {
    const entry = await addTimeEntry(database, ours, { projectId: website.id, date: "2026-12-04", duration: "1" });

    expect(
      await invalidFieldsOf(
        changeTimeEntry(database, ours, entry.id, { projectId: website.id, date: "2026-12-04", duration: "0" }),
      ),
    ).toEqual({ duration: "A duration must be more than zero." });
    const listed = (await listTimeEntries(database, ours)).flatMap((day) => day.entries);
    expect(listed).toContainEqual(entry);
  });

  it("does not change an entry of another workspace", async () => {
    const theirs = await signUp();
    const entry = await addTimeEntry(database, theirs, {
      projectId: (await projectOf(theirs)).id,
      date: "2026-12-04",
      duration: "1",
    });

    await expect(
      changeTimeEntry(database, ours, entry.id, { projectId: website.id, date: "2026-12-04", duration: "8" }),
    ).rejects.toThrow(TimeEntryNotFound);
    expect((await listTimeEntries(database, theirs))[0]?.entries).toEqual([entry]);
  });

  it.each(["", "not-a-uuid", "00000000-0000-0000-0000-000000000000"])("does not find the entry %j", async (id) => {
    await expect(
      changeTimeEntry(database, ours, id, { projectId: website.id, date: "2026-12-04", duration: "1" }),
    ).rejects.toThrow(new TimeEntryNotFound());
  });
});

describe("deleteTimeEntry", () => {
  it("removes the entry from its day", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const kept = await addTimeEntry(database, actor, { projectId: project.id, date: "2026-12-04", duration: "1" });
    const removed = await addTimeEntry(database, actor, { projectId: project.id, date: "2026-12-04", duration: "2" });

    await deleteTimeEntry(database, actor, removed.id);

    expect(await listTimeEntries(database, actor)).toEqual([{ date: "2026-12-04", totalMinutes: 60, entries: [kept] }]);
  });

  it("does not delete an entry of another workspace", async () => {
    const theirs = await signUp();
    const entry = await addTimeEntry(database, theirs, {
      projectId: (await projectOf(theirs)).id,
      date: "2026-12-04",
      duration: "1",
    });

    await expect(deleteTimeEntry(database, ours, entry.id)).rejects.toThrow(new TimeEntryNotFound());
    expect((await listTimeEntries(database, theirs))[0]?.entries).toEqual([entry]);
  });

  it.each(["", "not-a-uuid", "00000000-0000-0000-0000-000000000000"])("does not find the entry %j", async (id) => {
    await expect(deleteTimeEntry(database, ours, id)).rejects.toThrow(new TimeEntryNotFound());
  });
});

describe("a time entry on an invoice", () => {
  it("can be neither changed nor deleted, and is listed as on an invoice", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const entry = await addTimeEntry(database, actor, { projectId: project.id, date: "2026-12-04", duration: "1" });
    await createDraftInvoice(database, actor, { clientId: project.client.id, from: "2026-12-01", to: "2026-12-31" });

    await expect(changeTimeEntry(database, actor, entry.id, { projectId: project.id, date: "2026-12-04", duration: "8" })).rejects.toThrow(
      new TimeEntryOnInvoice(),
    );
    await expect(deleteTimeEntry(database, actor, entry.id)).rejects.toThrow(new TimeEntryOnInvoice());
    expect(await listTimeEntries(database, actor)).toEqual([
      { date: "2026-12-04", totalMinutes: 60, entries: [{ ...entry, onInvoice: true }] },
    ]);
  });
});

describe("the task of a time entry", () => {
  const notAvailable = { taskId: "Choose a task that is available on this project." };

  async function projectWithTasks(actor: Actor) {
    const project = await projectOf(actor);
    const design = await addTask(database, actor, { name: "Design", billable: true });
    const meeting = await addTask(database, actor, { name: "Meeting", billable: false });
    await changeProjectTasks(database, actor, project.id, [design.id, meeting.id]);
    return { project, design, meeting };
  }

  it("is one of the tasks available on the entry's project, shown with the entry", async () => {
    const actor = await signUp();
    const { project, meeting } = await projectWithTasks(actor);

    const entry = await addTimeEntry(database, actor, {
      projectId: project.id,
      taskId: meeting.id,
      date: "2026-12-04",
      duration: "1",
    });

    expect(entry.task).toEqual({ id: meeting.id, name: "Meeting", billable: false, archived: false });
    expect(await listTimeEntries(database, actor)).toEqual([{ date: "2026-12-04", totalMinutes: 60, entries: [entry] }]);
  });

  it.each([undefined, null, ""])("is left empty when the task is %j", async (taskId) => {
    const actor = await signUp();
    const { project } = await projectWithTasks(actor);

    const entry = await addTimeEntry(database, actor, { projectId: project.id, taskId, date: "2026-12-04", duration: "1" });

    expect(entry.task).toBeNull();
  });

  it("shows the task's current name and billable flag", async () => {
    const actor = await signUp();
    const { project, design } = await projectWithTasks(actor);
    await addTimeEntry(database, actor, { projectId: project.id, taskId: design.id, date: "2026-12-04", duration: "1" });

    await changeTask(database, actor, design.id, { name: "Visual design", billable: false });

    const [day] = await listTimeEntries(database, actor);
    expect(day?.entries[0]?.task).toEqual({ id: design.id, name: "Visual design", billable: false, archived: false });
  });

  it("refuses a task of the workspace that is not available on the project", async () => {
    const actor = await signUp();
    const { project } = await projectWithTasks(actor);
    const other = await addTask(database, actor, { name: "Support", billable: true });

    expect(
      await invalidFieldsOf(
        addTimeEntry(database, actor, { projectId: project.id, taskId: other.id, date: "2026-12-04", duration: "1" }),
      ),
    ).toEqual(notAvailable);
    expect(await listTimeEntries(database, actor)).toEqual([]);
  });

  it.each(["not-a-uuid", "00000000-0000-0000-0000-000000000000"])("refuses the task %j", async (taskId) => {
    expect(
      await invalidFieldsOf(addTimeEntry(database, ours, { projectId: website.id, taskId, date: "2026-12-04", duration: "1" })),
    ).toEqual(notAvailable);
  });

  it("refuses a task of another workspace", async () => {
    const theirs = await signUp();
    const { design } = await projectWithTasks(theirs);

    expect(
      await invalidFieldsOf(
        addTimeEntry(database, ours, { projectId: website.id, taskId: design.id, date: "2026-12-04", duration: "1" }),
      ),
    ).toEqual(notAvailable);
  });

  it("can be set, changed and cleared when the entry is changed", async () => {
    const actor = await signUp();
    const { project, design, meeting } = await projectWithTasks(actor);
    const entry = await addTimeEntry(database, actor, { projectId: project.id, date: "2026-12-04", duration: "1" });
    const details = { projectId: project.id, date: "2026-12-04", duration: "1" };

    const withDesign = await changeTimeEntry(database, actor, entry.id, { ...details, taskId: design.id });
    const withMeeting = await changeTimeEntry(database, actor, entry.id, { ...details, taskId: meeting.id });
    const withoutTask = await changeTimeEntry(database, actor, entry.id, { ...details, taskId: null });

    expect(withDesign).toEqual({ ...entry, task: design });
    expect(withMeeting).toEqual({ ...entry, task: meeting });
    expect(withoutTask).toEqual(entry);
  });

  it("refuses moving an entry with its task to a project where that task is not available", async () => {
    const actor = await signUp();
    const { project, design } = await projectWithTasks(actor);
    const other = await projectOf(actor);
    const entry = await addTimeEntry(database, actor, {
      projectId: project.id,
      taskId: design.id,
      date: "2026-12-04",
      duration: "1",
    });

    expect(
      await invalidFieldsOf(
        changeTimeEntry(database, actor, entry.id, { projectId: other.id, taskId: design.id, date: "2026-12-04", duration: "1" }),
      ),
    ).toEqual(notAvailable);
    expect((await listTimeEntries(database, actor))[0]?.entries).toEqual([entry]);
  });

  it("can be kept when it is no longer available on the entry's project", async () => {
    const actor = await signUp();
    const { project, design } = await projectWithTasks(actor);
    const entry = await addTimeEntry(database, actor, {
      projectId: project.id,
      taskId: design.id,
      date: "2026-12-04",
      duration: "1",
    });
    await changeProjectTasks(database, actor, project.id, []);

    const changed = await changeTimeEntry(database, actor, entry.id, {
      projectId: project.id,
      taskId: design.id,
      date: "2026-12-04",
      duration: "2",
      note: "Longer",
    });

    expect(changed).toEqual({ ...entry, durationMinutes: 120, note: "Longer" });
  });

  it("cannot be an archived task, neither on a new entry nor on a changed one", async () => {
    const actor = await signUp();
    const { project, design, meeting } = await projectWithTasks(actor);
    const entry = await addTimeEntry(database, actor, { projectId: project.id, taskId: meeting.id, date: "2026-12-04", duration: "1" });
    await archiveTask(database, actor, design.id);
    const archived = { taskId: "This task is archived and can no longer be chosen." };

    expect(
      await invalidFieldsOf(
        addTimeEntry(database, actor, { projectId: project.id, taskId: design.id, date: "2026-12-04", duration: "1" }),
      ),
    ).toEqual(archived);
    expect(
      await invalidFieldsOf(
        changeTimeEntry(database, actor, entry.id, { projectId: project.id, taskId: design.id, date: "2026-12-04", duration: "1" }),
      ),
    ).toEqual(archived);
    expect((await listTimeEntries(database, actor))[0]?.entries).toEqual([entry]);
  });

  it("stays on an entry, and is shown with it, after it is archived", async () => {
    const actor = await signUp();
    const { project, design } = await projectWithTasks(actor);
    const details = { projectId: project.id, taskId: design.id, date: "2026-12-04", duration: "1" };
    const entry = await addTimeEntry(database, actor, details);

    await archiveTask(database, actor, design.id);
    const changed = await changeTimeEntry(database, actor, entry.id, { ...details, duration: "2" });

    const archivedDesign = { ...design, archived: true };
    expect(changed).toEqual({ ...entry, durationMinutes: 120, task: archivedDesign });
    expect((await listTimeEntries(database, actor))[0]?.entries).toEqual([changed]);
  });
});
