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

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const address = { street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

function signUp() {
  return identity
    .signUp({ email: `${randomUUID()}@example.com`, password: "correct horse battery" })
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
      note: "Kick-off meeting",
      project: { id: project.id, name: "Website", client: project.client },
      hourlyRate: { amount: 9550, currency: "EUR" },
      onInvoice: false,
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

    expect(entries.map((entry) => [entry.date, entry.hourlyRate.amount])).toEqual([
      ["2026-01-01", 8000],
      ["2026-11-14", 8000],
      ["2026-11-15", 12000],
      ["2999-01-01", 9550],
    ]);
  });

  it("is the project's original rate for a date before every rate", async () => {
    const actor = await signUp();
    const project = await projectOf(actor, 9550);
    await rate(actor, project.id, 8000, "2026-11-01");
    await rate(actor, project.id, 7000, "2026-10-01");

    const entry = await log(actor, project.id, "2026-09-30");

    expect(entry.hourlyRate).toEqual({ amount: 9550, currency: "EUR" });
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
