import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { timeLinesOf } from "../../test/time-lines";
import { createIdentity, type Actor } from "../identity/identity";
import { changeInvoiceRounding } from "../identity/invoice-rounding";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { getWeek } from "../tracking/get-week";
import { listTimeEntries } from "../tracking/list-time-entries";
import { createDraftInvoice } from "./create-draft-invoice";
import { deleteDraftInvoice } from "./delete-draft-invoice";
import { getInvoice } from "./get-invoice";
import type { InvoiceRounding } from "./rounding";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const november = { from: "2026-11-01", to: "2026-11-30" };

async function workspaceWithTime(rounding: InvoiceRounding, durations: string[]) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  const client = await addClient(database, actor, { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  const project = await addProject(database, actor, {
    clientId: client.id,
    name: "Website",
    hourlyRate: { amount: 6000, currency: "EUR" },
    startsOn: "2026-01-01",
  });
  await changeInvoiceRounding(database, actor, rounding);
  for (const [day, duration] of durations.entries()) {
    await addTimeEntry(database, actor, { projectId: project.id, date: `2026-11-${String(day + 1).padStart(2, "0")}`, duration });
  }
  return { actor, clientId: client.id };
}

function draftOf(actor: Actor, clientId: string) {
  return createDraftInvoice(database, actor, { clientId, ...november });
}

describe("a draft in a workspace that rounds", () => {
  it.each([
    ["no rounding", { stepMinutes: null, direction: "up" }, ["0:01", "0:07", "0:59"], [1, 7, 59]],
    ["6 minutes up", { stepMinutes: 6, direction: "up" }, ["0:01", "0:06", "0:07", "0:12"], [6, 6, 12, 12]],
    ["15 minutes up", { stepMinutes: 15, direction: "up" }, ["0:01", "0:15", "0:16", "1:00"], [15, 15, 30, 60]],
    ["30 minutes up", { stepMinutes: 30, direction: "up" }, ["0:01", "0:30", "0:31", "1:00"], [30, 30, 60, 60]],
    ["6 minutes to the nearest", { stepMinutes: 6, direction: "nearest" }, ["0:02", "0:03", "0:06", "0:08", "0:09"], [0, 6, 6, 6, 12]],
    ["15 minutes to the nearest", { stepMinutes: 15, direction: "nearest" }, ["0:07", "0:08", "0:15", "0:22", "0:23"], [0, 15, 15, 15, 30]],
    ["30 minutes to the nearest", { stepMinutes: 30, direction: "nearest" }, ["0:14", "0:15", "0:30", "0:44", "0:45"], [0, 30, 30, 30, 60]],
  ] as const)("with %s bills each entry rounded and the line as their sum", async (_, rounding, durations, rounded) => {
    const { actor, clientId } = await workspaceWithTime(rounding, [...durations]);

    const draft = await draftOf(actor, clientId);

    const [line] = timeLinesOf(draft);
    const sum = rounded.reduce<number>((total, minutes) => total + minutes, 0);
    expect(line!.entries.map((entry) => entry.invoicedMinutes)).toEqual(rounded);
    expect(line!.minutes).toBe(sum);
    expect(line!.amount).toEqual({ amount: sum * 100, currency: "EUR" });
  });

  it("keeps the real duration of each entry next to its rounded minutes", async () => {
    const { actor, clientId } = await workspaceWithTime({ stepMinutes: 15, direction: "up" }, ["0:07"]);

    const draft = await draftOf(actor, clientId);

    expect(timeLinesOf(draft)[0]!.entries[0]).toMatchObject({ durationMinutes: 7, invoicedMinutes: 15 });
    expect((await listTimeEntries(database, actor))[0]!.entries[0]).toMatchObject({ durationMinutes: 7, onInvoice: true });
    expect((await getWeek(database, actor, "2026-11-01")).totalMinutes).toBe(7);
  });

  it("is not changed by a later change to the rounding", async () => {
    const { actor, clientId } = await workspaceWithTime({ stepMinutes: 30, direction: "up" }, ["0:07", "0:40"]);
    const draft = await draftOf(actor, clientId);

    await changeInvoiceRounding(database, actor, { stepMinutes: 6, direction: "nearest" });

    expect(await getInvoice(database, actor, draft.id)).toEqual(draft);
    expect(timeLinesOf(draft)[0]!.minutes).toBe(90);
  });

  it("frees its entries when deleted, so a new draft rounds them by the rounding of that moment", async () => {
    const { actor, clientId } = await workspaceWithTime({ stepMinutes: 30, direction: "up" }, ["0:07"]);
    await deleteDraftInvoice(database, actor, (await draftOf(actor, clientId)).id);
    await changeInvoiceRounding(database, actor, { stepMinutes: 6, direction: "up" });

    const draft = await draftOf(actor, clientId);

    expect(timeLinesOf(draft)[0]!.entries.map((entry) => entry.invoicedMinutes)).toEqual([12]);
  });
});
