import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity, type Actor } from "../identity/identity";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addTask } from "./add-task";
import { addTimeEntry } from "./add-time-entry";
import { archiveTask } from "./archive-task";
import { changeProjectTasks } from "./change-project-tasks";
import { getWeek } from "./get-week";
import { resumeTimer } from "./resume-timer";
import { startTimer } from "./start-timer";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { invalidFieldsOf } from "../../test/invalid-input";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const address = { street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

function signUp() {
  return identity
    .signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })
    .then(({ actor }) => actor);
}

async function projectOf(actor: Actor, name: string) {
  const client = await addClient(database, actor, { name: "Acme", ...address });
  return addProject(database, actor, { clientId: client.id, name, hourlyRate: { amount: 9550, currency: "EUR" } });
}

const weekOfThe30th = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];

describe("getWeek", () => {
  it("has a row per project and task with entries in the week, a cell per day from Monday, and totals", async () => {
    const actor = await signUp();
    const website = await projectOf(actor, "Website");
    const intranet = await projectOf(actor, "Intranet");
    const design = await addTask(database, actor, { name: "Design", billable: true });
    await changeProjectTasks(database, actor, website.id, [design.id]);
    const add = (projectId: string, date: string, duration: string, taskId?: string) =>
      addTimeEntry(database, actor, { projectId, taskId, date, duration });
    await add(website.id, "2026-11-30", "1:00");
    await add(website.id, "2026-12-02", "0:30", design.id);
    await add(website.id, "2026-12-02", "1:00", design.id);
    await add(intranet.id, "2026-12-06", "2:00");
    await add(intranet.id, "2026-11-29", "3:00");
    await add(intranet.id, "2026-12-07", "3:00");

    const week = await getWeek(database, actor, "2026-12-03");

    const cellsOf = (minutes: number[]) => weekOfThe30th.map((date, day) => expect.objectContaining({ date, totalMinutes: minutes[day] }));
    expect(week).toEqual({
      days: weekOfThe30th.map((date, day) => ({ date, totalMinutes: [60, 0, 90, 0, 0, 0, 120][day] })),
      previousWeek: "2026-11-23",
      nextWeek: "2026-12-07",
      totalMinutes: 270,
      rows: [
        {
          person: { id: actor.userId, name: expect.any(String) },
          project: { id: intranet.id, name: "Intranet", client: intranet.client },
          task: null,
          cells: cellsOf([0, 0, 0, 0, 0, 0, 120]),
          totalMinutes: 120,
        },
        {
          person: { id: actor.userId, name: expect.any(String) },
          project: { id: website.id, name: "Website", client: website.client },
          task: null,
          cells: cellsOf([60, 0, 0, 0, 0, 0, 0]),
          totalMinutes: 60,
        },
        {
          person: { id: actor.userId, name: expect.any(String) },
          project: { id: website.id, name: "Website", client: website.client },
          task: design,
          cells: cellsOf([0, 0, 90, 0, 0, 0, 0]),
          totalMinutes: 90,
        },
      ],
    });
  });

  it("lets a cell be typed in when it holds no entry or one entry that is not on an invoice and not running", async () => {
    const actor = await signUp();
    const website = await projectOf(actor, "Website");
    const add = (date: string, note?: string) =>
      addTimeEntry(database, actor, { projectId: website.id, date, duration: "1", note });
    const single = await add("2026-12-01", "Kick-off");
    await add("2026-12-02");
    await add("2026-12-02");
    await add("2026-11-27");
    await createDraftInvoice(database, actor, { clientId: website.client.id, from: "2026-11-27", to: "2026-11-27" });
    await add("2026-12-04");
    await startTimer(database, actor, { projectId: website.id, date: "2026-12-05" });

    const [row] = (await getWeek(database, actor, "2026-11-30")).rows;
    const invoicedWeek = (await getWeek(database, actor, "2026-11-27")).rows[0]!;

    expect(row!.cells).toEqual([
      { date: "2026-11-30", totalMinutes: 0, editable: true, entry: null },
      { date: "2026-12-01", totalMinutes: 60, editable: true, entry: { id: single.id, note: "Kick-off" } },
      { date: "2026-12-02", totalMinutes: 120, editable: false, entry: null },
      { date: "2026-12-03", totalMinutes: 0, editable: true, entry: null },
      { date: "2026-12-04", totalMinutes: 60, editable: true, entry: expect.objectContaining({ note: null }) },
      { date: "2026-12-05", totalMinutes: 0, editable: false, entry: null },
      { date: "2026-12-06", totalMinutes: 0, editable: true, entry: null },
    ]);
    expect(invoicedWeek.cells[4]).toEqual({ date: "2026-11-27", totalMinutes: 60, editable: false, entry: null });
  });

  it("counts a resumed entry by the minutes it had before its current run", async () => {
    const actor = await signUp();
    const website = await projectOf(actor, "Website");
    const entry = await addTimeEntry(database, actor, { projectId: website.id, date: "2026-12-04", duration: "1:00" });
    await resumeTimer(database, actor, entry.id, { today: "2026-12-04" }, new Date("2026-12-04T13:00:00Z"));

    const week = await getWeek(database, actor, "2026-12-04");

    expect(week.totalMinutes).toBe(60);
    expect(week.days[4]).toEqual({ date: "2026-12-04", totalMinutes: 60 });
    expect(week.rows[0]!.totalMinutes).toBe(60);
    expect(week.rows[0]!.cells[4]).toEqual({ date: "2026-12-04", totalMinutes: 60, editable: false, entry: null });
  });

  it("keeps the empty cells of an archived task read only and its entries changeable", async () => {
    const actor = await signUp();
    const website = await projectOf(actor, "Website");
    const design = await addTask(database, actor, { name: "Design", billable: true });
    await changeProjectTasks(database, actor, website.id, [design.id]);
    const entry = await addTimeEntry(database, actor, {
      projectId: website.id,
      taskId: design.id,
      date: "2026-12-01",
      duration: "1",
    });
    await archiveTask(database, actor, design.id);

    const [row] = (await getWeek(database, actor, "2026-12-01")).rows;

    expect(row!.cells.map(({ editable, entry }) => ({ editable, entry }))).toEqual(
      weekOfThe30th.map((date) =>
        date === "2026-12-01"
          ? { editable: true, entry: { id: entry.id, note: null } }
          : { editable: false, entry: null },
      ),
    );
  });

  it("starts the week on the Monday before a Sunday", async () => {
    const week = await getWeek(database, await signUp(), "2026-12-06");

    expect(week.days.map(({ date }) => date)).toEqual(weekOfThe30th);
  });

  it("shows only the user's own entries", async () => {
    const theirs = await signUp();
    await addTimeEntry(database, theirs, { projectId: (await projectOf(theirs, "Website")).id, date: "2026-12-01", duration: "1" });

    expect((await getWeek(database, await signUp(), "2026-12-01")).rows).toEqual([]);
  });

  it.each(["", "2026-02-30", "this week"])("refuses the date %j", async (date) => {
    expect(await invalidFieldsOf(getWeek(database, await signUp(), date))).toEqual({
      date: "Enter a date in the week, such as 2026-12-04.",
    });
  });
});
