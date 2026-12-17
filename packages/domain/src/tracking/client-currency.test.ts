import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { addDraftInvoiceLine } from "../billing/add-draft-invoice-line";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { creditInvoice } from "../billing/credit-invoice";
import { finaliseInvoice } from "../billing/finalise-invoice";
import { getInvoice } from "../billing/get-invoice";
import type { RenderInvoicePdf } from "../billing/invoice-document";
import { listAuditRecords } from "../audit/list-audit-records";
import { InvalidInput } from "../invalid-input";
import { createIdentity, type Actor } from "../identity/identity";
import { updateWorkspaceSettings, type WorkspaceSettingsInput } from "../identity/workspace-settings";
import { addClient, type NewClient } from "./add-client";
import { addProject } from "./add-project";
import { addTask } from "./add-task";
import { addTaskRate } from "./add-task-rate";
import { addTimeEntry } from "./add-time-entry";
import { changeClient } from "./change-client";
import { previewClientCurrencyChange } from "./client-currency";
import { changeProjectTasks } from "./change-project-tasks";
import { listTimeEntries } from "./list-time-entries";
import { projectsWithRates } from "../../test/admin-view";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const studio: WorkspaceSettingsInput = { companyName: "Studio", country: "NL", taxName: "VAT", defaultVatRate: "21", paymentTermDays: 30 };

async function signUp() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, studio);
  return actor;
}

const boston: NewClient = { name: "Boston Inc", street: "1 Main Street", postalCode: "02108", city: "Boston", country: "US" };

const render: RenderInvoicePdf = async () => new TextEncoder().encode(randomUUID());

const refused = new InvalidInput({
  currency: "The currency of this client cannot be changed: it has a finalised invoice or credit note, and those keep their currency.",
});

const dollars = (amount: number) => ({ amount, currency: "USD" as const });
const pounds = (amount: number) => ({ amount, currency: "GBP" as const });

async function clientInDollars(actor: Actor) {
  const client = await addClient(database, actor, { ...boston, currency: "USD" });
  const project = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: dollars(12000) });
  const design = await addTask(database, actor, { name: "Design", billable: true });
  await changeProjectTasks(database, actor, project.id, [design.id]);
  await addTaskRate(database, actor, project.id, design.id, { hourlyRate: dollars(15000), startsOn: "2026-01-01" });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-02", duration: "2:00" });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-12-01", duration: "1:00" });
  const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" });
  await addDraftInvoiceLine(database, actor, draft.id, { description: "Hosting", quantity: "1", unitPrice: dollars(5000) });
  return { client, project, draft };
}

describe("changing the currency of a client", () => {
  it("changes the currency of its rates, unbilled time and open drafts without converting an amount", async () => {
    const actor = await signUp();
    const { client, draft } = await clientInDollars(actor);

    expect((await changeClient(database, actor, client.id, { ...boston, currency: "GBP" })).currency).toBe("GBP");

    const [project] = await projectsWithRates(database, actor);
    expect(project!.rates.map(({ hourlyRate }) => hourlyRate)).toEqual([pounds(12000)]);
    expect(project!.taskRates.map(({ hourlyRate }) => hourlyRate)).toEqual([pounds(15000)]);
    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    expect(entries.map(({ hourlyRate }) => hourlyRate)).toEqual([pounds(12000), pounds(12000)]);
    const followed = await getInvoice(database, actor, draft.id);
    expect(followed.currency).toBe("GBP");
    expect(followed.lines.map(({ amount }) => amount)).toEqual([pounds(24000), pounds(5000)]);
    expect(followed.totals.total).toEqual(pounds(29000));
  });

  it("is refused once the client has a finalised invoice, and nothing changes", async () => {
    const actor = await signUp();
    const { client, draft } = await clientInDollars(actor);
    await finaliseInvoice(database, actor, draft.id, render, "2026-12-10");

    await expect(changeClient(database, actor, client.id, { ...boston, currency: "GBP" })).rejects.toThrow(refused);

    const [project] = await projectsWithRates(database, actor);
    expect(project!.rates.map(({ hourlyRate }) => hourlyRate)).toEqual([dollars(12000)]);
    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    expect(entries.map(({ hourlyRate }) => hourlyRate)).toEqual([dollars(12000), dollars(12000)]);
    expect((await getInvoice(database, actor, draft.id)).currency).toBe("USD");
  });

  it("is refused once the client has a credit note", async () => {
    const actor = await signUp();
    const { client, draft } = await clientInDollars(actor);
    await finaliseInvoice(database, actor, draft.id, render, "2026-12-10");
    await creditInvoice(database, actor, draft.id, render, "2026-12-11");

    await expect(changeClient(database, actor, client.id, { ...boston, currency: "GBP" })).rejects.toThrow(refused);
  });

  it("leaves the invoices and time of other clients untouched", async () => {
    const actor = await signUp();
    const other = await clientInDollars(actor);
    await finaliseInvoice(database, actor, other.draft.id, render, "2026-12-10");
    const client = await addClient(database, actor, { ...boston, name: "Cambridge Ltd", currency: "USD" });

    await changeClient(database, actor, client.id, { ...boston, name: "Cambridge Ltd", currency: "GBP" });

    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    expect(entries.map(({ hourlyRate }) => hourlyRate)).toEqual([dollars(12000), dollars(12000)]);
    const invoice = await getInvoice(database, actor, other.draft.id);
    expect(invoice.currency).toBe("USD");
    expect(invoice.totals.total).toEqual(dollars(29000));
  });

  it("writes one audit record for the client that lists what changed with it, and one for each draft", async () => {
    const actor = await signUp();
    const { client, draft } = await clientInDollars(actor);

    await changeClient(database, actor, client.id, { ...boston, currency: "GBP" });

    const entryIds = (await listTimeEntries(database, actor)).flatMap((day) => day.entries.map(({ id }) => id));
    const [clientRecord] = (await listAuditRecords(database, actor, client.id)).filter(({ action }) => action === "client.changed");
    const moved = (amount: number) => ({ id: expect.any(String), before: dollars(amount), after: pounds(amount) });
    expect(clientRecord).toMatchObject({
      before: { currency: "USD" },
      after: {
        currency: "GBP",
        changedWithCurrency: {
          projectRates: [moved(12000)],
          taskRates: [moved(15000)],
          timeEntries: [moved(12000), moved(12000)],
          draftIds: [draft.id],
        },
      },
    });
    const movedEntryIds = (clientRecord!.after as { changedWithCurrency: { timeEntries: { id: string }[] } }).changedWithCurrency.timeEntries.map(
      ({ id }) => id,
    );
    expect(movedEntryIds.toSorted()).toEqual(entryIds.toSorted());
    expect((await listAuditRecords(database, actor, draft.id)).at(-1)).toMatchObject({
      action: "invoice.currency_changed",
      before: { currency: "USD", totals: { total: dollars(29000) } },
      after: { currency: "GBP", totals: { total: pounds(29000) } },
    });
  });

  it("keeps the number a user sees when the currencies have a different number of decimals", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, { ...boston, currency: "USD" });
    await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: dollars(12050) });

    await changeClient(database, actor, client.id, { ...boston, currency: "JPY" });
    expect((await projectsWithRates(database, actor))[0]!.hourlyRate).toEqual({ amount: 121, currency: "JPY" });

    await changeClient(database, actor, client.id, { ...boston, currency: "EUR" });
    expect((await projectsWithRates(database, actor))[0]!.hourlyRate).toEqual({ amount: 12100, currency: "EUR" });
  });

  it("keeps the number a user sees on the lines of a draft when the decimals differ", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, { ...boston, currency: "USD" });
    const project = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: dollars(12050) });
    await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-02", duration: "2:00" });
    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" });

    await changeClient(database, actor, client.id, { ...boston, currency: "JPY" });

    const followed = await getInvoice(database, actor, draft.id);
    expect(followed.lines.map((line) => (line.kind === "time" ? [line.rate, line.amount] : []))).toEqual([
      [{ amount: 121, currency: "JPY" }, { amount: 242, currency: "JPY" }],
    ]);
  });
});

describe("the preview of a change of currency", () => {
  it("counts the rates, unbilled time entries and open drafts that change with it", async () => {
    const actor = await signUp();
    const { client } = await clientInDollars(actor);

    expect(await previewClientCurrencyChange(database, actor, client.id)).toEqual({
      problem: null,
      rates: 2,
      unbilledTimeEntries: 2,
      drafts: 1,
    });
  });

  it("says why the currency cannot change once the client has a finalised invoice", async () => {
    const actor = await signUp();
    const { client, draft } = await clientInDollars(actor);
    await finaliseInvoice(database, actor, draft.id, render, "2026-12-10");

    expect(await previewClientCurrencyChange(database, actor, client.id)).toEqual({
      problem: refused.fields.currency,
      rates: 0,
      unbilledTimeEntries: 0,
      drafts: 0,
    });
  });
});
