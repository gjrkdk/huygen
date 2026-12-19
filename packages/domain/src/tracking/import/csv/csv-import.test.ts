import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeEach, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../../../test/identity";
import { invalidFieldsOf } from "../../../../test/invalid-input";
import { createIdentity, type Actor } from "../../../identity/identity";
import { updateWorkspaceSettings } from "../../../identity/workspace-settings";
import { listTimeEntries } from "../../list-time-entries";
import { listTasks } from "../../list-tasks";
import { listAuditRecords } from "../../../audit/list-audit-records";
import { confirmImport } from "../confirm-import";
import { changeImport } from "../change-import";
import { getImportPreview } from "../get-import-preview";
import { listImports } from "../list-imports";
import { undoImport } from "../undo-import";
import { addClient } from "../../add-client";
import { addProject } from "../../add-project";
import { readCsvColumns } from "./read-csv-columns";
import { stageCsvImport, type CsvMapping } from "./stage-csv-import";
import { clientsWithDetails, projectsWithRates } from "../../../../test/admin-view";
import { FreePlanLimitReached } from "../../../identity/free-plan-limits";
import { dayInMilliseconds } from "../../../calendar-date";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

let actor: Actor;

beforeEach(async () => {
  ({ actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" }));
  await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
});

const custom = [
  "Day;Customer;Job;Activity;Hours;Description;Hourly rate;Billable",
  "2026-11-02;Acme;Website;Design;1,5;Homepage;95,00;yes",
  "2026-11-03;Acme;Website;Admin;0:30;;;no",
  '2026-11-04;" Globex ";App;Design;01:30:00;"Screens; first draft";110;yes',
].join("\r\n");

const customMapping: CsvMapping = {
  date: "Day",
  client: "Customer",
  project: "Job",
  task: "Activity",
  duration: "Hours",
  note: "Description",
  rate: "Hourly rate",
  billable: "Billable",
};

function entriesOf(days: Awaited<ReturnType<typeof listTimeEntries>>) {
  return days
    .flatMap((day) => day.entries)
    .map(({ date, durationMinutes, note, hourlyRate, project, task, sourceApp, invoicedElsewhere }) => ({
      date,
      durationMinutes,
      note,
      hourlyRate,
      project: project.name,
      task: task?.name ?? null,
      sourceApp,
      invoicedElsewhere,
    }));
}

describe("readCsvColumns", () => {
  it("reads the columns of a file separated by commas, semicolons or tabs", () => {
    expect(readCsvColumns(custom)).toEqual({ columns: ["Day", "Customer", "Job", "Activity", "Hours", "Description", "Hourly rate", "Billable"], recognised: null });
    expect(readCsvColumns('﻿Date,"Project, name",Hours\n2026-11-02,Website,1')).toEqual({ columns: ["Date", "Project, name", "Hours"], recognised: null });
    expect(readCsvColumns("Date\tProject\tHours\n")).toEqual({ columns: ["Date", "Project", "Hours"], recognised: null });
  });

  it("refuses a file without columns", async () => {
    expect(() => readCsvColumns("")).toThrow();
    expect(await invalidFieldsOf(Promise.resolve().then(() => readCsvColumns("  \n")))).toEqual({ file: "The file is empty. Upload a CSV export with a header row." });
  });
});

describe("stageCsvImport", () => {
  it("reads the file with its mapping and shows what the import would create, writing nothing", async () => {
    const preview = await stageCsvImport(database, actor, { file: custom, tool: "Timely", mapping: customMapping });

    expect(preview).toMatchObject({
      source: "csv",
      tool: "Timely",
      counts: {
        clients: { new: 2, matched: 0, importedBefore: 0 },
        projects: { new: 2, matched: 0, importedBefore: 0 },
        tasks: { new: 2, matched: 0, importedBefore: 0 },
        timeEntries: { new: 3, importedBefore: 0 },
      },
      clients: [
        { name: "Acme", outcome: "new" },
        { name: "Globex", outcome: "new" },
      ],
      projects: [
        { name: "Website", clientName: "Acme", outcome: "new" },
        { name: "App", clientName: "Globex", outcome: "new" },
      ],
      tasks: [
        { name: "Design", outcome: "new" },
        { name: "Admin", outcome: "new" },
      ],
      people: [],
      person: null,
      warnings: [],
      dateOrder: null,
      projectRates: [],
    });
    expect(await clientsWithDetails(database, actor)).toEqual([]);
  });

  it("refuses a mapping without a date, a project or a duration, or with a column the file does not have", async () => {
    expect(await invalidFieldsOf(stageCsvImport(database, actor, { file: custom, tool: "Timely", mapping: { client: "Customer" } }))).toEqual({
      date: "Choose the column with the date.",
      project: "Choose the column with the project.",
      duration: "Choose the column with the duration, or the columns with the start and the end.",
    });
    expect(await invalidFieldsOf(stageCsvImport(database, actor, { file: custom, tool: "Timely", mapping: { ...customMapping, note: "Notes" } }))).toEqual({
      note: 'The file has no column "Notes".',
    });
    expect(await invalidFieldsOf(stageCsvImport(database, actor, { file: custom, tool: " ", mapping: customMapping }))).toEqual({
      tool: "Enter the name of the tool the file comes from.",
    });
  });

  it("names the rows it cannot read, on the field of their column", async () => {
    const file = ["Day,Job,Hours", "2026-11-02,Website,1.5", "2026-11-03,Website,soon", "someday,Website,1"].join("\n");

    expect(await invalidFieldsOf(stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", duration: "Hours" } }))).toEqual({
      date: 'Row 4 has a date Huygen cannot read: "someday".',
      duration: 'Row 3 has a duration Huygen cannot read: "soon".',
    });
  });

  it("refuses dates written in different orders that fit no single one", async () => {
    const file = ["Day,Job,Hours", "13/04/2026,Website,1", "04/13/2026,Website,1"].join("\n");

    expect(await invalidFieldsOf(stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", duration: "Hours" } }))).toEqual({
      date: "The dates in the file are not all written in the same order.",
    });
  });
});

describe("confirmImport from a CSV", () => {
  it("writes clients, projects, tasks and time with the rate of each row, from the tool the user named", async () => {
    const staged = await stageCsvImport(database, actor, { file: custom, tool: "Timely", mapping: customMapping });

    const result = await confirmImport(database, actor, staged.id);

    expect(result.counts.timeEntries).toEqual({ new: 3, importedBefore: 0 });
    expect((await clientsWithDetails(database, actor)).map(({ name, currency }) => ({ name, currency }))).toEqual([
      { name: "Acme", currency: "EUR" },
      { name: "Globex", currency: "EUR" },
    ]);
    expect((await projectsWithRates(database, actor)).map(({ name, rates }) => ({ name, rates }))).toEqual([
      { name: "App", rates: [{ hourlyRate: { amount: 11000, currency: "EUR" }, startsOn: "2026-11-04" }] },
      { name: "Website", rates: [{ hourlyRate: { amount: 9500, currency: "EUR" }, startsOn: "2026-11-02" }] },
    ]);
    expect((await listTasks(database, actor)).map(({ name, billable }) => ({ name, billable }))).toEqual([
      { name: "Admin", billable: false },
      { name: "Design", billable: true },
    ]);
    expect(entriesOf(await listTimeEntries(database, actor))).toEqual([
      { date: "2026-11-04", durationMinutes: 90, note: "Screens; first draft", hourlyRate: { amount: 11000, currency: "EUR" }, project: "App", task: "Design", sourceApp: "Timely", invoicedElsewhere: null },
      { date: "2026-11-03", durationMinutes: 30, note: null, hourlyRate: { amount: 0, currency: "EUR" }, project: "Website", task: "Admin", sourceApp: "Timely", invoicedElsewhere: null },
      { date: "2026-11-02", durationMinutes: 90, note: "Homepage", hourlyRate: { amount: 9500, currency: "EUR" }, project: "Website", task: "Design", sourceApp: "Timely", invoicedElsewhere: null },
    ]);
  });

  it("writes one audit record with the source and the counts", async () => {
    const staged = await stageCsvImport(database, actor, { file: custom, tool: "Timely", mapping: customMapping });

    await confirmImport(database, actor, staged.id);

    expect(await listAuditRecords(database, actor, staged.id)).toMatchObject([
      { action: "import.confirmed", after: { source: "csv", tool: "Timely", counts: { timeEntries: { new: 3, importedBefore: 0 } } } },
    ]);
  });

  it("creates nothing twice when the same file, whose rows have no id, is uploaded again", async () => {
    const file = [custom, "2026-11-03;Acme;Website;Admin;0:30;;;no"].join("\n");
    await confirmImport(database, actor, (await stageCsvImport(database, actor, { file, tool: "Timely", mapping: customMapping })).id);

    const again = await stageCsvImport(database, actor, { file, tool: "Timely", mapping: customMapping });

    expect(again.counts).toEqual({
      clients: { new: 0, matched: 0, importedBefore: 2 },
      projects: { new: 0, matched: 0, importedBefore: 2 },
      tasks: { new: 0, matched: 0, importedBefore: 2 },
      timeEntries: { new: 0, importedBefore: 4 },
    });
    await confirmImport(database, actor, again.id);
    expect(entriesOf(await listTimeEntries(database, actor))).toHaveLength(4);
  });

  it("recognises a row by its fingerprint of date, project, task, duration, note and start", async () => {
    await confirmImport(database, actor, (await stageCsvImport(database, actor, { file: custom, tool: "Timely", mapping: customMapping })).id);
    const changed = custom.replace("2026-11-02;Acme;Website;Design;1,5;Homepage", "2026-11-02;Acme;Website;Design;1,5;Homepage again");

    const again = await stageCsvImport(database, actor, { file: changed, tool: "Timely", mapping: customMapping });

    expect(again.counts.timeEntries).toEqual({ new: 1, importedBefore: 2 });
  });

  it("recognises a row by its id when the file has one", async () => {
    const file = ["Id,Day,Job,Hours,Note", "17,2026-11-02,Website,1,Draft"].join("\n");
    const mapping = { id: "Id", date: "Day", project: "Job", duration: "Hours", note: "Note" };
    await confirmImport(database, actor, (await stageCsvImport(database, actor, { file, tool: "Timely", mapping })).id);

    const again = await stageCsvImport(database, actor, { file: file.replace("Draft", "Final"), tool: "Timely", mapping });

    expect(again.counts.timeEntries).toEqual({ new: 0, importedBefore: 1 });
  });

  it("keeps the ids of different tools apart", async () => {
    const file = ["Id,Day,Job,Hours", "17,2026-11-02,Website,1"].join("\n");
    const mapping = { id: "Id", date: "Day", project: "Job", duration: "Hours" };
    await confirmImport(database, actor, (await stageCsvImport(database, actor, { file, tool: "Toggl", mapping })).id);

    const other = await stageCsvImport(database, actor, { file, tool: "Clockify", mapping });

    expect(other.counts.timeEntries).toEqual({ new: 1, importedBefore: 0 });
  });

  it("puts time without a client under a client named No client", async () => {
    const file = ["Day,Job,Hours", "2026-11-02,Website,1"].join("\n");

    const preview = await stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", duration: "Hours" } });

    expect(preview.projects).toEqual([{ name: "Website", clientName: "No client", outcome: "new" }]);
  });

  it("works out the duration from the start and the end, also past midnight", async () => {
    const file = ["Day,Job,From,To", "2026-11-02,Website,09:15,10:45", "2026-11-03,Website,11:30 PM,1:00 AM", "2026-11-04,Website,2026-11-04 13:00:00,2026-11-04 13:20:00"].join("\n");
    const staged = await stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", start: "From", end: "To" } });

    await confirmImport(database, actor, staged.id);

    expect(entriesOf(await listTimeEntries(database, actor)).map(({ durationMinutes }) => durationMinutes)).toEqual([20, 90, 90]);
  });

  it("derives the rate from the amount and the duration", async () => {
    const file = ["Day,Job,Hours,Amount", "2026-11-02,Website,1.5,150.00", "2026-11-03,Website,0:20,33.33"].join("\n");
    const staged = await stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", duration: "Hours", amount: "Amount" } });

    await confirmImport(database, actor, staged.id);

    expect(entriesOf(await listTimeEntries(database, actor)).map(({ hourlyRate }) => hourlyRate)).toEqual([
      { amount: 9999, currency: "EUR" },
      { amount: 10000, currency: "EUR" },
    ]);
  });

  it("takes the currency from a currency column, otherwise the workspace's default", async () => {
    const file = ["Day,Client,Job,Hours,Rate,Currency", "2026-11-02,Acme,Website,1,100,usd", "2026-11-01,Globex,App,1,80,"].join("\n");
    const staged = await stageCsvImport(database, actor, {
      file,
      tool: "Timely",
      mapping: { date: "Day", client: "Client", project: "Job", duration: "Hours", rate: "Rate", currency: "Currency" },
    });

    await confirmImport(database, actor, staged.id);

    expect((await clientsWithDetails(database, actor)).map(({ name, currency }) => ({ name, currency }))).toEqual([
      { name: "Acme", currency: "USD" },
      { name: "Globex", currency: "EUR" },
    ]);
    expect(entriesOf(await listTimeEntries(database, actor)).map(({ hourlyRate }) => hourlyRate)).toEqual([
      { amount: 10000, currency: "USD" },
      { amount: 8000, currency: "EUR" },
    ]);
  });

  it("refuses a currency Huygen does not know", async () => {
    const file = ["Day,Job,Hours,Currency", "2026-11-02,Website,1,XYZ"].join("\n");

    expect(
      await invalidFieldsOf(stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", duration: "Hours", currency: "Currency" } })),
    ).toEqual({ currency: 'Row 2 has a currency Huygen cannot use: "XYZ".' });
  });

  it("brings time invoiced in the tool over invoiced there and locked, with its invoice number when the column holds one", async () => {
    const file = ["Day,Job,Hours,Invoiced", "2026-11-02,Website,1,1001", "2026-11-03,Website,1,yes", "2026-11-04,Website,1,no", "2026-11-05,Website,1,"].join("\n");
    const staged = await stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", duration: "Hours", invoiced: "Invoiced" } });

    await confirmImport(database, actor, staged.id);

    expect(entriesOf(await listTimeEntries(database, actor)).map(({ invoicedElsewhere }) => invoicedElsewhere)).toEqual([
      null,
      null,
      { tool: "Timely", number: null },
      { tool: "Timely", number: "1001" },
    ]);
  });

  it("splits a task that is billable in some rows and not in others, and gives non-billable time without a task a non-billable task", async () => {
    const file = ["Day,Job,Task,Hours,Billable", "2026-11-02,Website,Design,1,true", "2026-11-03,Website,Design,1,false", "2026-11-04,Website,,1,0"].join("\n");
    const staged = await stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", task: "Task", duration: "Hours", billable: "Billable" } });

    await confirmImport(database, actor, staged.id);

    expect((await listTasks(database, actor)).map(({ name, billable }) => ({ name, billable }))).toEqual([
      { name: "Design", billable: true },
      { name: "Design (non-billable)", billable: false },
      { name: "Non-billable", billable: false },
    ]);
  });

  it("refuses rows of one client in different currencies", async () => {
    const file = ["Day,Client,Job,Hours,Rate,Currency", "2026-11-02,Acme,Website,1,100,USD", "2026-11-03,acme,Website,1,90,EUR"].join("\n");

    expect(
      await invalidFieldsOf(
        stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", client: "Client", project: "Job", duration: "Hours", rate: "Rate", currency: "Currency" } }),
      ),
    ).toEqual({ currency: "The time of Acme you would import is in USD and EUR. A client's time is in one currency." });
  });

  it("checks the currency only among rows that can be imported together", async () => {
    const file = ["Day,Who,Client,Job,Hours,Rate,Currency", "2026-11-02,Sam,Acme,Website,1,100,USD", "2026-11-03,Robin,Acme,Website,1,90,EUR"].join("\n");
    const mapping = { date: "Day", person: "Who", client: "Client", project: "Job", duration: "Hours", rate: "Rate", currency: "Currency" };

    const staged = await stageCsvImport(database, actor, { file, tool: "Timely", mapping });
    await changeImport(database, actor, staged.id, { person: "Robin" });
    await confirmImport(database, actor, staged.id);

    expect((await clientsWithDetails(database, actor)).map(({ name, currency }) => ({ name, currency }))).toEqual([{ name: "Acme", currency: "EUR" }]);
  });

  it("refuses the person whose rows, with the rows without a person, are in different currencies for one client", async () => {
    const file = ["Day,Who,Client,Job,Hours,Rate,Currency", "2026-11-02,Sam,Acme,Website,1,100,USD", "2026-11-03,Robin,Acme,Website,1,90,EUR", "2026-11-04,,Acme,Website,1,80,USD"].join("\n");
    const mapping = { date: "Day", person: "Who", client: "Client", project: "Job", duration: "Hours", rate: "Rate", currency: "Currency" };
    const staged = await stageCsvImport(database, actor, { file, tool: "Timely", mapping });

    expect(await invalidFieldsOf(changeImport(database, actor, staged.id, { person: "Robin" }))).toEqual({
      person: "The time of Acme you would import is in EUR and USD. A client's time is in one currency.",
    });
    await changeImport(database, actor, staged.id, { person: "Sam" });
    await confirmImport(database, actor, staged.id);
    expect((await clientsWithDetails(database, actor)).map(({ name, currency }) => ({ name, currency }))).toEqual([{ name: "Acme", currency: "USD" }]);
  });

  it("does not let a row without a person that matches your currency clash with another person's rows", async () => {
    const file = ["Day,Who,Client,Job,Hours,Rate,Currency", "2026-11-02,Sam,Acme,Website,1,100,USD", "2026-11-03,Robin,Acme,Website,1,90,EUR", "2026-11-04,,Acme,Website,1,80,EUR"].join("\n");
    const mapping = { date: "Day", person: "Who", client: "Client", project: "Job", duration: "Hours", rate: "Rate", currency: "Currency" };

    const staged = await stageCsvImport(database, actor, { file, tool: "Timely", mapping });
    await changeImport(database, actor, staged.id, { person: "Robin" });
    await confirmImport(database, actor, staged.id);

    expect((await clientsWithDetails(database, actor)).map(({ name, currency }) => ({ name, currency }))).toEqual([{ name: "Acme", currency: "EUR" }]);
    expect(entriesOf(await listTimeEntries(database, actor))).toHaveLength(2);
  });

  it("does not let a skipped row decide the currency of a client", async () => {
    const file = ["Day,Client,Job,Hours,Rate,Currency", "2026-11-02,Acme,Website,0,100,USD", "2026-11-03,Acme,Website,1,90,EUR"].join("\n");

    const staged = await stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", client: "Client", project: "Job", duration: "Hours", rate: "Rate", currency: "Currency" } });
    await confirmImport(database, actor, staged.id);

    expect((await clientsWithDetails(database, actor)).map(({ name, currency }) => ({ name, currency }))).toEqual([{ name: "Acme", currency: "EUR" }]);
  });

  it("treats an empty client and a client named No client as one client for its currency", async () => {
    const file = ["Day,Client,Job,Hours,Rate,Currency", "2026-11-02,,Website,1,100,USD", "2026-11-03,No client,Website,1,90,EUR"].join("\n");

    expect(
      await invalidFieldsOf(
        stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", client: "Client", project: "Job", duration: "Hours", rate: "Rate", currency: "Currency" } }),
      ),
    ).toEqual({ currency: "The time of No client you would import is in USD and EUR. A client's time is in one currency." });
  });

  it("refuses an invoiced value that is neither yes, no nor an invoice number", async () => {
    const file = ["Day,Job,Hours,Invoiced", "2026-11-02,Website,1,Unpaid"].join("\n");

    expect(
      await invalidFieldsOf(stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", duration: "Hours", invoiced: "Invoiced" } })),
    ).toEqual({ invoiced: 'Row 2 has an invoiced value Huygen cannot read: "Unpaid". Use yes, no or the invoice number.' });
  });

  it("recognises rows without an id again when the file is uploaded under another tool name or with another billable value", async () => {
    await confirmImport(database, actor, (await stageCsvImport(database, actor, { file: custom, tool: "Timely", mapping: customMapping })).id);

    const again = await stageCsvImport(database, actor, { file: custom.replace(";yes", ";no"), tool: "Timely app", mapping: customMapping });

    expect(again.counts.timeEntries).toEqual({ new: 0, importedBefore: 3 });
  });

  it("refuses a file larger than 10 MB", async () => {
    const file = ["Day,Job,Hours", "2026-11-02,Website,1"].join("\n") + " ".repeat(10 * 1024 * 1024);

    expect(await invalidFieldsOf(stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", duration: "Hours" } }))).toEqual({
      file: "The file is larger than 10 MB. Export a shorter period and import it in parts.",
    });
  });

  it("refuses a billable value it cannot read", async () => {
    const file = ["Day,Job,Hours,Billable", "2026-11-02,Website,1,maybe"].join("\n");

    expect(
      await invalidFieldsOf(stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", duration: "Hours", billable: "Billable" } })),
    ).toEqual({ billable: 'Row 2 has a billable value Huygen cannot read: "maybe". Use yes or no.' });
  });
});

describe("choices in the preview of a CSV", () => {
  const ambiguous = ["Day,Job,Hours,Rate", "03/04/2026,Website,1,100", "05/04/2026,Website,1,100"].join("\n");
  const ambiguousMapping = { date: "Day", project: "Job", duration: "Hours", rate: "Rate" };

  it("asks how an ambiguous date is written and brings in no time until the user chooses", async () => {
    const staged = await stageCsvImport(database, actor, { file: ambiguous, tool: "Timely", mapping: ambiguousMapping });

    expect(staged.dateOrder).toEqual({ choices: ["day_month_year", "month_day_year"], chosen: null });
    expect(staged.counts.timeEntries).toEqual({ new: 0, importedBefore: 0 });
    expect(await invalidFieldsOf(confirmImport(database, actor, staged.id))).toEqual({ dateOrder: "Choose how the file writes its dates." });

    const chosen = await changeImport(database, actor, staged.id, { dateOrder: "month_day_year" });

    expect(chosen.dateOrder).toEqual({ choices: ["day_month_year", "month_day_year"], chosen: "month_day_year" });
    expect(chosen.counts.timeEntries).toEqual({ new: 2, importedBefore: 0 });
    await confirmImport(database, actor, staged.id);
    expect(entriesOf(await listTimeEntries(database, actor)).map(({ date }) => date)).toEqual(["2026-05-04", "2026-03-04"]);
  });

  it("refuses a date order the file is not written in", async () => {
    const staged = await stageCsvImport(database, actor, { file: ambiguous, tool: "Timely", mapping: ambiguousMapping });

    expect(await invalidFieldsOf(changeImport(database, actor, staged.id, { dateOrder: "year_month_day" }))).toEqual({
      dateOrder: "Choose one of the date orders the file can be read in.",
    });
  });

  const shared = ["Day,Who,Client,Job,Hours", "2026-11-02,Robin,Acme,Website,1", "2026-11-03,Sam,Globex,App,2", "2026-11-04,Robin,Acme,Website,3"].join("\n");
  const sharedMapping = { date: "Day", person: "Who", client: "Client", project: "Job", duration: "Hours" };

  it("lets the user pick which person in the file they are and imports only their rows", async () => {
    const staged = await stageCsvImport(database, actor, { file: shared, tool: "Timely", mapping: sharedMapping });

    expect(staged.people).toEqual([
      { sourceId: "Robin", name: "Robin" },
      { sourceId: "Sam", name: "Sam" },
    ]);
    expect(staged.person).toBeNull();
    expect(staged.counts.timeEntries.new).toBe(0);
    expect(await invalidFieldsOf(confirmImport(database, actor, staged.id))).toEqual({ person: "Choose which person in the file you are." });

    const chosen = await changeImport(database, actor, staged.id, { person: "Robin" });

    expect(chosen.person).toBe("Robin");
    expect(chosen.clients).toEqual([{ name: "Acme", outcome: "new" }]);
    expect(chosen.counts.timeEntries.new).toBe(2);
    await confirmImport(database, actor, staged.id);
    expect(entriesOf(await listTimeEntries(database, actor)).map(({ durationMinutes }) => durationMinutes)).toEqual([180, 60]);
  });

  it("refuses a person who is not in the file", async () => {
    const staged = await stageCsvImport(database, actor, { file: shared, tool: "Timely", mapping: sharedMapping });

    expect(await invalidFieldsOf(changeImport(database, actor, staged.id, { person: "Alex" }))).toEqual({ person: "Choose a person from the file." });
  });

  const withoutRates = ["Day,Client,Job,Hours,Billable", "2026-11-02,Acme,Website,1.5,yes", "2026-11-03,Acme,Website,1,no", "2026-11-04,Globex,App,1,yes"].join("\n");
  const withoutRatesMapping = { date: "Day", client: "Client", project: "Job", duration: "Hours", billable: "Billable" };

  it("asks no rate for a project whose time is all non-billable", async () => {
    const file = ["Day,Job,Hours,Billable", "2026-11-02,Internal,1,no"].join("\n");

    const staged = await stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", project: "Job", duration: "Hours", billable: "Billable" } });

    expect(staged.projectRates).toEqual([]);
    expect(staged.warnings).toEqual([]);
  });

  it("imports rows without a person for whoever the user picks", async () => {
    const file = ["Day,Who,Job,Hours", "2026-11-02,Robin,Website,1", "2026-11-03,Sam,Website,2", "2026-11-04,,Website,3"].join("\n");
    const staged = await stageCsvImport(database, actor, { file, tool: "Timely", mapping: { date: "Day", person: "Who", project: "Job", duration: "Hours" } });

    const chosen = await changeImport(database, actor, staged.id, { person: "Sam" });

    expect(chosen.counts.timeEntries.new).toBe(2);
  });

  it("takes an entered rate away again", async () => {
    const staged = await stageCsvImport(database, actor, { file: withoutRates, tool: "Timely", mapping: withoutRatesMapping });
    const website = staged.projectRates[0]!.project;
    await changeImport(database, actor, staged.id, { projectRates: [{ project: website, hourlyRate: { amount: 9000, currency: "EUR" } }] });

    const cleared = await changeImport(database, actor, staged.id, { projectRates: [{ project: website, hourlyRate: null }] });

    expect(cleared.projectRates[0]!.hourlyRate).toBeNull();
  });

  it("asks for an hourly rate per project when the file has no rate or amount, and warns until one is given", async () => {
    const staged = await stageCsvImport(database, actor, { file: withoutRates, tool: "Timely", mapping: withoutRatesMapping });

    expect(staged.projectRates).toEqual([
      { project: expect.any(String), projectName: "Website", clientName: "Acme", currency: "EUR", hourlyRate: null },
      { project: expect.any(String), projectName: "App", clientName: "Globex", currency: "EUR", hourlyRate: null },
    ]);
    expect(staged.warnings).toEqual([
      { kind: "without_rate", projectName: "Website", clientName: "Acme" },
      { kind: "without_rate", projectName: "App", clientName: "Globex" },
    ]);

    const website = staged.projectRates[0]!.project;
    const rated = await changeImport(database, actor, staged.id, { projectRates: [{ project: website, hourlyRate: { amount: 9000, currency: "EUR" } }] });

    expect(rated.projectRates[0]).toMatchObject({ projectName: "Website", hourlyRate: { amount: 9000, currency: "EUR" } });
    expect(rated.warnings).toEqual([{ kind: "without_rate", projectName: "App", clientName: "Globex" }]);
    await confirmImport(database, actor, staged.id);
    expect((await projectsWithRates(database, actor)).find(({ name }) => name === "Website")?.hourlyRate).toEqual({ amount: 9000, currency: "EUR" });
    expect(entriesOf(await listTimeEntries(database, actor)).map(({ project, hourlyRate }) => [project, hourlyRate?.amount])).toEqual([
      ["App", 0],
      ["Website", 0],
      ["Website", 9000],
    ]);
  });

  it("refuses a rate for a project that asks none, or in another currency than its client's", async () => {
    const staged = await stageCsvImport(database, actor, { file: withoutRates, tool: "Timely", mapping: withoutRatesMapping });
    const website = staged.projectRates[0]!.project;

    expect(await invalidFieldsOf(changeImport(database, actor, staged.id, { projectRates: [{ project: "elsewhere", hourlyRate: { amount: 9000, currency: "EUR" } }] }))).toEqual({
      projectRates: "Enter rates only for the projects the preview asks a rate for.",
    });
    expect(await invalidFieldsOf(changeImport(database, actor, staged.id, { projectRates: [{ project: website, hourlyRate: { amount: 9000, currency: "USD" } }] }))).toEqual({
      projectRates: "An hourly rate is in the client's currency, EUR.",
    });
  });

  it("keeps the choices when the preview is shown again", async () => {
    const staged = await stageCsvImport(database, actor, { file: shared, tool: "Timely", mapping: sharedMapping });
    await changeImport(database, actor, staged.id, { person: "Sam" });

    expect((await getImportPreview(database, actor, staged.id)).person).toBe("Sam");
  });
});

describe("undoImport of a CSV", () => {
  it("removes only what the import created, including fingerprinted and invoiced time, and names the tool", async () => {
    const acme = await addClient(database, actor, { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
    await addProject(database, actor, { clientId: acme.id, name: "Website", hourlyRate: { amount: 9500, currency: "EUR" } });
    const file = ["Id,Day,Client,Job,Task,Hours,Rate,Invoiced", ",2026-11-02,Acme,Website,Design,1,95,", "7,2026-11-03,Acme,Website,Design,2,95,1001", ",2026-11-04,Globex,App,,1,80,"].join("\n");
    const staged = await stageCsvImport(database, actor, {
      file,
      tool: "Timely",
      mapping: { id: "Id", date: "Day", client: "Client", project: "Job", task: "Task", duration: "Hours", rate: "Rate", invoiced: "Invoiced" },
    });
    await confirmImport(database, actor, staged.id);
    expect(await listImports(database, actor)).toMatchObject([{ id: staged.id, source: "csv", tool: "Timely" }]);

    const undone = await undoImport(database, actor, staged.id);

    expect(undone).toEqual({ id: staged.id, source: "csv", tool: "Timely", removed: { clients: 1, projects: 1, tasks: 1, timeEntries: 3 } });
    expect(await listTimeEntries(database, actor)).toEqual([]);
    expect((await clientsWithDetails(database, actor)).map(({ name }) => name)).toEqual(["Acme"]);
    expect((await projectsWithRates(database, actor)).map(({ name }) => name)).toEqual(["Website"]);
    expect(await listTasks(database, actor)).toEqual([]);
    expect(await listImports(database, actor)).toEqual([]);
    expect((await listAuditRecords(database, actor, staged.id)).map(({ action, after }) => ({ action, after }))).toEqual([
      expect.objectContaining({ action: "import.confirmed" }),
      { action: "import.undone", after: { source: "csv", tool: "Timely", removed: { clients: 1, projects: 1, tasks: 1, timeEntries: 3 } } },
    ]);

    const again = await stageCsvImport(database, actor, {
      file,
      tool: "Timely",
      mapping: { id: "Id", date: "Day", client: "Client", project: "Job", task: "Task", duration: "Hours", rate: "Rate", invoiced: "Invoiced" },
    });
    expect(again.counts.timeEntries).toEqual({ new: 3, importedBefore: 0 });
  });
});

describe("importing on the free plan", () => {
  const onTheFreePlan = { billing: true, now: new Date(Date.now() + 31 * dayInMilliseconds) };
  const initech = { name: "Initech", street: "Main Street 1", postalCode: "1011 AB", city: "Amsterdam", country: "NL" };

  it("is refused when it would bring the workspace above 2 clients, and creates nothing", async () => {
    await addClient(database, actor, initech);
    const { id } = await stageCsvImport(database, actor, { file: custom, tool: "Timely", mapping: customMapping });

    await expect(confirmImport(database, actor, id, {}, onTheFreePlan)).rejects.toThrow(FreePlanLimitReached);

    expect((await clientsWithDetails(database, actor)).map(({ name }) => name)).toEqual(["Initech"]);
  });

  it("is allowed up to 2 clients on the free plan", async () => {
    const { id } = await stageCsvImport(database, actor, { file: custom, tool: "Timely", mapping: customMapping });

    await expect(confirmImport(database, actor, id, {}, onTheFreePlan)).resolves.toBeDefined();

    expect(await clientsWithDetails(database, actor)).toHaveLength(2);
  });

  it("is allowed beyond 2 clients on the paid plan and without billing", async () => {
    await addClient(database, actor, initech);
    await addClient(database, actor, { ...initech, name: "Initech Labs" });
    const first = await stageCsvImport(database, actor, { file: custom, tool: "Timely", mapping: customMapping });
    await expect(confirmImport(database, actor, first.id, {}, { billing: true })).resolves.toBeDefined();
    const second = await stageCsvImport(database, actor, { file: custom.replaceAll("Acme", "Hooli").replace("Globex", "Umbrella"), tool: "Timely", mapping: customMapping });
    await expect(confirmImport(database, actor, second.id, {}, { billing: false, now: onTheFreePlan.now })).resolves.toBeDefined();

    expect(await clientsWithDetails(database, actor)).toHaveLength(6);
  });
});
