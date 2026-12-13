import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity, type Actor } from "../identity/identity";
import { getWorkspaceSettings, updateWorkspaceSettings, type WorkspaceSettingsInput } from "../identity/workspace-settings";
import { InvalidInput } from "../invalid-input";
import { addClient, type NewClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addProjectRate } from "../tracking/add-project-rate";
import { addTask } from "../tracking/add-task";
import { addTaskRate } from "../tracking/add-task-rate";
import { addTimeEntry } from "../tracking/add-time-entry";
import { changeClient } from "../tracking/change-client";
import { changeProjectTasks } from "../tracking/change-project-tasks";
import { listClients } from "../tracking/list-clients";
import { addDraftInvoiceLine } from "./add-draft-invoice-line";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import type { RenderInvoicePdf } from "./invoice-document";
import { listInvoices } from "./list-invoices";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const studio: WorkspaceSettingsInput = { companyName: "Studio", country: "NL", taxName: "VAT", defaultVatRate: "21", paymentTermDays: 30 };

async function signUp(settings: Partial<WorkspaceSettingsInput> = {}) {
  const { actor } = await identity.signUp({ email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, { ...studio, ...settings });
  return actor;
}

const boston: NewClient = { name: "Boston Inc", street: "1 Main Street", postalCode: "02108", city: "Boston", country: "US" };

const render: RenderInvoicePdf = async () => new TextEncoder().encode(randomUUID());

const dollars = (amount: number) => ({ amount, currency: "USD" as const });
const euros = (amount: number) => ({ amount, currency: "EUR" as const });

async function draftInDollars(actor: Actor) {
  const client = await addClient(database, actor, { ...boston, currency: "USD" });
  const project = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: dollars(12000) });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-02", duration: "2:00" });
  const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" });
  return { client, project, draft };
}

describe("the default currency of a workspace", () => {
  it("is EUR for a new workspace, can be changed and is kept when a change leaves it out", async () => {
    const actor = await signUp();
    expect((await getWorkspaceSettings(database, actor)).defaultCurrency).toBe("EUR");

    expect((await updateWorkspaceSettings(database, actor, { ...studio, defaultCurrency: "GBP" })).defaultCurrency).toBe("GBP");
    expect((await updateWorkspaceSettings(database, actor, studio)).defaultCurrency).toBe("GBP");
    expect((await getWorkspaceSettings(database, actor)).defaultCurrency).toBe("GBP");
  });

  it("refuses a currency the ECB does not publish a rate for", async () => {
    const actor = await signUp();

    await expect(updateWorkspaceSettings(database, actor, { ...studio, defaultCurrency: "BGN" as "EUR" })).rejects.toThrow(InvalidInput);
  });

  it("writes a change to the audit log", async () => {
    const actor = await signUp();

    await updateWorkspaceSettings(database, actor, { ...studio, defaultCurrency: "USD" });

    expect((await listAuditRecords(database, actor, actor.workspaceId)).at(-1)).toMatchObject({
      action: "workspace.settings_changed",
      before: { defaultCurrency: "EUR" },
      after: { defaultCurrency: "USD" },
    });
  });
});

describe("the currency of a client", () => {
  it("is the workspace's default for a new client, or the one it is given", async () => {
    const actor = await signUp({ defaultCurrency: "CHF" });

    expect((await addClient(database, actor, boston)).currency).toBe("CHF");
    expect((await addClient(database, actor, { ...boston, currency: "USD" })).currency).toBe("USD");
    expect((await listClients(database, actor)).map(({ currency }) => currency).sort()).toEqual(["CHF", "USD"]);
  });

  it("refuses a currency the ECB does not publish a rate for", async () => {
    const actor = await signUp();

    await expect(addClient(database, actor, { ...boston, currency: "XYZ" as "EUR" })).rejects.toThrow(InvalidInput);
  });

  it("is written to the audit log when the client is added", async () => {
    const actor = await signUp();

    const client = await addClient(database, actor, { ...boston, currency: "USD" });

    expect(await listAuditRecords(database, actor, client.id)).toEqual([
      expect.objectContaining({ action: "client.added", before: null, after: expect.objectContaining({ name: "Boston Inc", currency: "USD" }) }),
    ]);
  });

  it("is kept when a change leaves it out and cannot be changed yet", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, { ...boston, currency: "USD" });

    expect((await changeClient(database, actor, client.id, { ...boston, city: "Cambridge" })).currency).toBe("USD");
    expect((await changeClient(database, actor, client.id, { ...boston, currency: "USD" })).currency).toBe("USD");
    await expect(changeClient(database, actor, client.id, { ...boston, currency: "EUR" })).rejects.toThrow(InvalidInput);
  });
});

describe("the rates of a client's projects and tasks", () => {
  it("are in the client's currency and a rate in another currency is refused", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, { ...boston, currency: "USD" });

    await expect(addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: euros(10000) })).rejects.toThrow(
      new InvalidInput({ hourlyRate: "An hourly rate is in the client's currency, USD." }),
    );
    const project = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: dollars(12000) });
    expect(project.hourlyRate).toEqual(dollars(12000));
    await expect(addProjectRate(database, actor, project.id, { hourlyRate: euros(13000) })).rejects.toThrow(InvalidInput);
    expect((await addProjectRate(database, actor, project.id, { hourlyRate: dollars(13000) })).hourlyRate).toEqual(dollars(13000));

    const design = await addTask(database, actor, { name: "Design", billable: true });
    await changeProjectTasks(database, actor, project.id, [design.id]);
    await expect(addTaskRate(database, actor, project.id, design.id, { hourlyRate: euros(14000) })).rejects.toThrow(InvalidInput);
    const withTaskRate = await addTaskRate(database, actor, project.id, design.id, { hourlyRate: dollars(14000) });
    expect(withTaskRate.taskRates.map(({ hourlyRate }) => hourlyRate)).toEqual([dollars(14000)]);
  });
});

describe("the currency of an invoice", () => {
  it("is the client's on a draft, fixed on the finalised invoice and copied to its credit note", async () => {
    const actor = await signUp();
    const { draft } = await draftInDollars(actor);
    expect(draft.currency).toBe("USD");
    expect(draft.totals.total).toEqual(dollars(24000));

    const invoice = await finaliseInvoice(database, actor, draft.id, render);
    expect(invoice.currency).toBe("USD");
    const creditNote = await creditInvoice(database, actor, draft.id, render);
    expect(creditNote.currency).toBe("USD");
    expect(creditNote.totals.total).toEqual(dollars(-24000));
    expect((await getInvoice(database, actor, draft.id)).currency).toBe("USD");
  });

  it("is given to each invoice in the list with its total, never summed with another currency", async () => {
    const actor = await signUp();
    await draftInDollars(actor);

    expect((await listInvoices(database, actor)).map(({ currency, total }) => ({ currency, total }))).toEqual([
      { currency: "USD", total: dollars(24000) },
    ]);
  });

  it("refuses a line in another currency", async () => {
    const actor = await signUp();
    const { draft } = await draftInDollars(actor);

    await expect(
      addDraftInvoiceLine(database, actor, draft.id, { description: "Hosting", quantity: "1", unitPrice: euros(5000) }),
    ).rejects.toThrow(new InvalidInput({ unitPrice: "A line is in the currency of the invoice, USD." }));
  });

  it("writes amounts without decimals in yen", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, { ...boston, name: "Tokyo KK", country: "JP", currency: "JPY" });
    const project = await addProject(database, actor, { clientId: client.id, name: "App", hourlyRate: { amount: 15000, currency: "JPY" } });
    await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-02", duration: "1:30" });

    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" });

    expect(draft.totals.subtotal).toEqual({ amount: 22500, currency: "JPY" });
  });
});
