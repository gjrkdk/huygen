import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { deleteDraftInvoice } from "../billing/delete-draft-invoice";
import { createIdentity, type Actor } from "../identity/identity";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addProjectRate } from "./add-project-rate";
import { addTimeEntry } from "./add-time-entry";
import { listTimeEntries } from "./list-time-entries";
import { startTimer } from "./start-timer";
import { todayInUtc } from "../calendar-date";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const euros = (amount: number) => ({ amount, currency: "EUR" as const });

async function projectOfNewWorkspace({ withRateIn2026 = true } = {}) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  const client = await addClient(database, actor, {
    name: "Acme",
    street: "Keizersgracht 1",
    postalCode: "1015 CJ",
    city: "Amsterdam",
    country: "NL",
  });
  const project = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: euros(9550) });
  if (withRateIn2026) {
    await addProjectRate(database, actor, project.id, { hourlyRate: euros(8000), startsOn: "2026-01-01" });
  }
  return { actor, client, project };
}

function log(actor: Actor, projectId: string, date: string) {
  return addTimeEntry(database, actor, { projectId, date, duration: "1" });
}

async function entriesOn(actor: Actor, date: string) {
  return (await listTimeEntries(database, actor)).flatMap((day) => day.entries).filter((entry) => entry.date === date);
}

async function ratesByDate(actor: Actor) {
  const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
  return Object.fromEntries(
    entries.map((entry) => [`${entry.date}${entry.onInvoice ? " invoiced" : ""}`, entry.hourlyRate?.amount]),
  );
}

describe("a project rate with a start date in the past", () => {
  it("is copied onto a timer started on a date it covers", async () => {
    const { actor, project } = await projectOfNewWorkspace();

    const running = await startTimer(database, actor, { projectId: project.id, date: "2026-10-20" });

    expect(running.hourlyRate).toEqual(euros(8000));
  });

  it("gives the uninvoiced entries from that date on the new rate, and leaves invoiced and earlier entries alone", async () => {
    const { actor, client, project } = await projectOfNewWorkspace();
    await log(actor, project.id, "2026-10-05");
    await log(actor, project.id, "2026-10-25");
    await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-10-01", to: "2026-10-31" });
    await log(actor, project.id, "2026-10-10");
    await log(actor, project.id, "2026-10-20");
    await log(actor, project.id, "2026-11-30");

    await addProjectRate(database, actor, project.id, { hourlyRate: euros(12000), startsOn: "2026-10-15" });

    expect(await ratesByDate(actor)).toEqual({
      "2026-10-05 invoiced": 8000,
      "2026-10-10": 8000,
      "2026-10-20": 12000,
      "2026-10-25 invoiced": 8000,
      "2026-11-30": 12000,
    });
  });

  it("does not change the entries covered by a later rate", async () => {
    const { actor, client, project } = await projectOfNewWorkspace();
    await addProjectRate(database, actor, project.id, { hourlyRate: euros(12000), startsOn: "2026-10-15" });
    await log(actor, project.id, "2026-10-07");
    await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-10-07", to: "2026-10-07" });
    await log(actor, project.id, "2026-09-30");
    await log(actor, project.id, "2026-10-05");
    await log(actor, project.id, "2026-10-20");

    await addProjectRate(database, actor, project.id, { hourlyRate: euros(10000), startsOn: "2026-10-01" });

    expect(await ratesByDate(actor)).toEqual({
      "2026-09-30": 8000,
      "2026-10-05": 10000,
      "2026-10-07 invoiced": 8000,
      "2026-10-20": 12000,
    });
  });

  it("replaces the rate that starts on the same date, and gives its entries the new rate", async () => {
    const { actor, project } = await projectOfNewWorkspace();
    await addProjectRate(database, actor, project.id, { hourlyRate: euros(12000), startsOn: "2026-10-15" });
    await log(actor, project.id, "2026-10-20");

    const changed = await addProjectRate(database, actor, project.id, {
      hourlyRate: euros(11000),
      startsOn: "2026-10-15",
    });

    expect(changed.rates.filter((rate) => rate.startsOn === "2026-10-15")).toEqual([
      { hourlyRate: euros(11000), startsOn: "2026-10-15" },
    ]);
    expect(await ratesByDate(actor)).toEqual({ "2026-10-20": 11000 });
  });

  it("gives entries dated before every start date the replacing rate when the project's first rate is replaced", async () => {
    const { actor, client, project } = await projectOfNewWorkspace({ withRateIn2026: false });
    await log(actor, project.id, "2026-09-01");
    await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-09-01", to: "2026-09-30" });
    await log(actor, project.id, "2026-10-01");

    await addProjectRate(database, actor, project.id, { hourlyRate: euros(10000), startsOn: todayInUtc() });
    await log(actor, project.id, "2026-10-02");

    expect(await ratesByDate(actor)).toEqual({
      "2026-09-01 invoiced": 9550,
      "2026-10-01": 10000,
      "2026-10-02": 10000,
    });
  });

  it("gives entries dated before every start date the rate with the earliest start date", async () => {
    const { actor, project } = await projectOfNewWorkspace();

    await log(actor, project.id, "2025-06-01");

    expect(await ratesByDate(actor)).toEqual({ "2025-06-01": 8000 });
  });

  it("makes a rate with an earlier start than every other rate the earliest, also for the entries before it", async () => {
    const { actor, client, project } = await projectOfNewWorkspace();
    await log(actor, project.id, "2025-05-01");
    await createDraftInvoice(database, actor, { clientId: client.id, from: "2025-05-01", to: "2025-05-31" });
    await log(actor, project.id, "2025-06-01");
    await log(actor, project.id, "2025-08-01");
    await log(actor, project.id, "2026-02-01");

    await addProjectRate(database, actor, project.id, { hourlyRate: euros(7000), startsOn: "2025-07-01" });
    await log(actor, project.id, "2025-06-01");

    expect((await entriesOn(actor, "2025-06-01")).map((entry) => entry.hourlyRate?.amount)).toEqual([7000, 7000]);
    expect(await ratesByDate(actor)).toEqual({
      "2025-05-01 invoiced": 8000,
      "2025-06-01": 7000,
      "2025-08-01": 7000,
      "2026-02-01": 8000,
    });
  });

  it("gives entries released from a deleted draft invoice the rate valid on their date", async () => {
    const { actor, client, project } = await projectOfNewWorkspace();
    const onDraft = await log(actor, project.id, "2026-10-20");
    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-10-01", to: "2026-10-31" });
    await log(actor, project.id, "2026-10-20");
    await addProjectRate(database, actor, project.id, { hourlyRate: euros(12000), startsOn: "2026-10-15" });

    await deleteDraftInvoice(database, actor, draft.id);

    expect((await entriesOn(actor, "2026-10-20")).map((entry) => entry.hourlyRate?.amount)).toEqual([12000, 12000]);
    expect((await listAuditRecords(database, actor, onDraft.id)).at(-1)).toMatchObject({
      action: "time_entry.changed",
      before: { date: "2026-10-20", hourlyRate: euros(8000) },
      after: { date: "2026-10-20", hourlyRate: euros(12000) },
    });
  });

  it("writes an audit record that lists which entries got a new rate", async () => {
    const { actor, client, project } = await projectOfNewWorkspace();
    await log(actor, project.id, "2026-10-25");
    await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-10-01", to: "2026-10-31" });
    await log(actor, project.id, "2026-10-10");
    const rewritten = await log(actor, project.id, "2026-10-20");

    await addProjectRate(database, actor, project.id, { hourlyRate: euros(12000), startsOn: "2026-10-15" });

    const records = await listAuditRecords(database, actor, project.id);
    expect(records.map(({ action, actorUserId, before, after }) => ({ action, actorUserId, before, after }))).toEqual([
      {
        action: "project.added",
        actorUserId: actor.userId,
        before: null,
        after: { clientId: client.id, name: "Website", hourlyRate: euros(9550), startsOn: expect.any(String) },
      },
      {
        action: "project.rate_added",
        actorUserId: actor.userId,
        before: null,
        after: { startsOn: "2026-01-01", hourlyRate: euros(8000), entriesWithNewRate: [] },
      },
      {
        action: "project.rate_added",
        actorUserId: actor.userId,
        before: null,
        after: {
          startsOn: "2026-10-15",
          hourlyRate: euros(12000),
          entriesWithNewRate: [{ id: rewritten.id, date: "2026-10-20", previousHourlyRate: euros(8000) }],
        },
      },
    ]);
  });

  it("writes the new rate into the audit log of every entry that got it", async () => {
    const { actor, project } = await projectOfNewWorkspace();
    const rewritten = await log(actor, project.id, "2026-10-20");

    await addProjectRate(database, actor, project.id, { hourlyRate: euros(12000), startsOn: "2026-10-15" });

    const [, changed] = await listAuditRecords(database, actor, rewritten.id);
    expect(changed).toMatchObject({
      action: "time_entry.changed",
      before: { date: "2026-10-20", hourlyRate: euros(8000) },
      after: { date: "2026-10-20", hourlyRate: euros(12000) },
    });
  });

  it("records the rate it replaces", async () => {
    const { actor, project } = await projectOfNewWorkspace();

    await addProjectRate(database, actor, project.id, { hourlyRate: euros(8500), startsOn: "2026-01-01" });

    const [, , replacing] = await listAuditRecords(database, actor, project.id);
    expect(replacing!.before).toEqual({ startsOn: "2026-01-01", hourlyRate: euros(8000) });
  });
});
