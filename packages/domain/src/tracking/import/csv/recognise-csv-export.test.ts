import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeEach, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../../../test/identity";
import { createIdentity, type Actor } from "../../../identity/identity";
import { updateWorkspaceSettings } from "../../../identity/workspace-settings";
import { listTimeEntries } from "../../list-time-entries";
import { confirmImport } from "../confirm-import";
import { readCsvColumns } from "./read-csv-columns";
import { stageCsvImport } from "./stage-csv-import";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

let actor: Actor;

beforeEach(async () => {
  ({ actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" }));
  await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
});

const harvest = [
  "Date,Client,Project,Project Code,Task,Notes,Hours,Hours Rounded,Billable?,Invoiced?,First Name,Last Name,Roles,Employee?,Billable Rate,Billable Amount,Cost Rate,Cost Amount,Currency,External Reference URL",
  '2026-11-02,Acme,Website,"",Design,Homepage,1.50,1.5,Yes,No,Robin,Test,,Yes,95.00,142.50,0.0,0.0,British Pound - GBP,',
  '2026-11-03,Acme,Website,"",Admin,Internal,0.50,0.5,No,No,Robin,Test,,Yes,95.00,0.00,0.0,0.0,British Pound - GBP,',
  '2026-11-04,Acme,Website,"",Design,Billed,2.00,2.0,Yes,Yes,Robin,Test,,Yes,95.00,190.00,0.0,0.0,British Pound - GBP,',
].join("\n");

const toggl = [
  "User,Email,Client,Project,Task,Description,Billable,Start date,Start time,End date,End time,Duration,Tags,Amount (EUR)",
  "Anna Weber,anna@example.com,Acme,Website,Design,Homepage,Yes,2026-11-02,09:00:00,2026-11-02,10:30:00,01:30:00,,142.50",
  "Anna Weber,anna@example.com,Acme,Website,,Internal,No,2026-11-03,13:00:00,2026-11-03,13:30:00,00:30:00,,0.00",
].join("\n");

const clockify = [
  '"Project","Client","Description","Task","User","Group","Email","Tags","Billable","Start Date","Start Time","End Date","End Time","Duration (h)","Duration (decimal)","Billable Rate (EUR)","Billable Amount (EUR)"',
  '"Website","Acme","Homepage","Design","Robin Test","","robin@example.com","","Yes","11/02/2026","09:00:00 AM","11/02/2026","10:30:00 AM","01:30:00","1.50","95.00","142.50"',
  '"Website","Acme","Internal","Admin","Robin Test","","robin@example.com","","No","11/13/2026","01:00:00 PM","11/13/2026","01:30:00 PM","00:30:00","0.50","95.00","0.00"',
].join("\n");

const kimai = [
  '"Date","From","To","Duration","Rate","Internal rate","User","Name","Customer","Project","Activity","Description","Exported","Tags","Hourly rate","Fixed rate"',
  '"2026-11-02","09:00","10:30","5400"," EUR 142.50 "," EUR 142.50 ","admin","admin","Acme","Website","Design","Homepage","Open","",""," "',
  '"2026-11-04","13:00","15:00","7200"," EUR 190.00 "," EUR 190.00 ","admin","admin","Acme","Website","Design","Billed","Exported","",""," "',
].join("\n");

async function importRecognised(file: string) {
  const { recognised } = readCsvColumns(file);
  const staged = await stageCsvImport(database, actor, { file, tool: recognised!.tool, mapping: recognised!.mapping });
  await confirmImport(database, actor, staged.id);
  return (await listTimeEntries(database, actor))
    .flatMap((day) => day.entries)
    .map(({ date, durationMinutes, note, hourlyRate, task, sourceApp, invoicedElsewhere }) => ({
      date,
      durationMinutes,
      note,
      hourlyRate,
      task: task?.name ?? null,
      sourceApp,
      invoiced: invoicedElsewhere !== null,
    }));
}

describe("recognising an export", () => {
  it("recognises Harvest and fills in its mapping", () => {
    expect(readCsvColumns(harvest).recognised).toEqual({
      tool: "Harvest",
      mapping: {
        date: "Date",
        client: "Client",
        project: "Project",
        task: "Task",
        duration: "Hours",
        note: "Notes",
        billable: "Billable?",
        rate: "Billable Rate",
        currency: "Currency",
        invoiced: "Invoiced?",
      },
    });
  });

  it("recognises Toggl, Clockify and Kimai", () => {
    expect(readCsvColumns(toggl).recognised).toEqual({
      tool: "Toggl",
      mapping: {
        date: "Start date",
        client: "Client",
        project: "Project",
        task: "Task",
        person: "User",
        duration: "Duration",
        start: "Start time",
        end: "End time",
        note: "Description",
        billable: "Billable",
      },
    });
    expect(readCsvColumns(clockify).recognised).toEqual({
      tool: "Clockify",
      mapping: {
        date: "Start Date",
        client: "Client",
        project: "Project",
        task: "Task",
        person: "User",
        duration: "Duration (decimal)",
        start: "Start Time",
        end: "End Time",
        note: "Description",
        billable: "Billable",
      },
    });
    expect(readCsvColumns(kimai).recognised).toEqual({
      tool: "Kimai",
      mapping: {
        date: "Date",
        client: "Customer",
        project: "Project",
        task: "Activity",
        person: "User",
        start: "From",
        end: "To",
        note: "Description",
        invoiced: "Exported",
      },
    });
  });

  it("leaves an unknown file unrecognised", () => {
    expect(readCsvColumns("Day,Job,Hours\n2026-11-02,Website,1").recognised).toBeNull();
  });
});

describe("importing a recognised export", () => {
  it("brings in Harvest time with its rate, billability, currency and invoiced time", async () => {
    expect(await importRecognised(harvest)).toEqual([
      { date: "2026-11-04", durationMinutes: 120, note: "Billed", hourlyRate: { amount: 9500, currency: "GBP" }, task: "Design", sourceApp: "Harvest", invoiced: true },
      { date: "2026-11-03", durationMinutes: 30, note: "Internal", hourlyRate: { amount: 0, currency: "GBP" }, task: "Admin", sourceApp: "Harvest", invoiced: false },
      { date: "2026-11-02", durationMinutes: 90, note: "Homepage", hourlyRate: { amount: 9500, currency: "GBP" }, task: "Design", sourceApp: "Harvest", invoiced: false },
    ]);
  });

  it("brings in Toggl time, with non-billable time on the non-billable task", async () => {
    expect(await importRecognised(toggl)).toEqual([
      { date: "2026-11-03", durationMinutes: 30, note: "Internal", hourlyRate: { amount: 0, currency: "EUR" }, task: "Non-billable", sourceApp: "Toggl", invoiced: false },
      { date: "2026-11-02", durationMinutes: 90, note: "Homepage", hourlyRate: { amount: 0, currency: "EUR" }, task: "Design", sourceApp: "Toggl", invoiced: false },
    ]);
  });

  it("brings in Clockify time with its date order read from the file", async () => {
    expect(await importRecognised(clockify)).toEqual([
      { date: "2026-11-13", durationMinutes: 30, note: "Internal", hourlyRate: { amount: 0, currency: "EUR" }, task: "Admin", sourceApp: "Clockify", invoiced: false },
      { date: "2026-11-02", durationMinutes: 90, note: "Homepage", hourlyRate: { amount: 0, currency: "EUR" }, task: "Design", sourceApp: "Clockify", invoiced: false },
    ]);
  });

  it("brings in Kimai time from its start and end, with exported time as invoiced", async () => {
    expect(await importRecognised(kimai)).toEqual([
      { date: "2026-11-04", durationMinutes: 120, note: "Billed", hourlyRate: { amount: 0, currency: "EUR" }, task: "Design", sourceApp: "Kimai", invoiced: true },
      { date: "2026-11-02", durationMinutes: 90, note: "Homepage", hourlyRate: { amount: 0, currency: "EUR" }, task: "Design", sourceApp: "Kimai", invoiced: false },
    ]);
  });
});
