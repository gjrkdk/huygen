import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { changeDraftInvoice } from "./change-draft-invoice";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import { changeInvoiceNumbering } from "./invoice-numbering";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const today = "2026-12-10";
const render = async () => new TextEncoder().encode(randomUUID());

async function workspace() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
  const client = await addClient(database, actor, {
    name: "Acme",
    street: "Keizersgracht 1",
    postalCode: "1015 CJ",
    city: "Amsterdam",
    country: "NL",
  });
  const project = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } });
  let day = 0;
  async function draft() {
    day += 1;
    const date = `2026-11-${String(day).padStart(2, "0")}`;
    await addTimeEntry(database, actor, { projectId: project.id, date, duration: "1:00" });
    return createDraftInvoice(database, actor, { clientId: client.id, from: date, to: date }, today);
  }
  async function finalisedOn(invoiceDate: string) {
    return finaliseInvoice(database, actor, (await draft()).id, render, invoiceDate);
  }
  async function warningFor(invoiceDate: string | null) {
    const created = await draft();
    if (invoiceDate) await changeDraftInvoice(database, actor, created.id, { invoiceDate, dueDate: null }, today);
    return (await getInvoice(database, actor, created.id, today)).laterInvoice;
  }
  return { actor, finalisedOn, warningFor, draft };
}

describe("the invoice that is later dated than a draft", () => {
  it("is the last invoice of the series when the draft's invoice date is before its date", async () => {
    const { finalisedOn, warningFor } = await workspace();
    await finalisedOn("2026-12-10");

    expect(await warningFor("2026-12-01")).toEqual({ number: "2026-0001", invoiceDate: "2026-12-10" });
  });

  it("is the last invoice compared with the date that applies when the draft has no invoice date of its own", async () => {
    const { finalisedOn, warningFor } = await workspace();
    await finalisedOn("2026-12-20");

    expect(await warningFor(null)).toEqual({ number: "2026-0001", invoiceDate: "2026-12-20" });
  });

  it("is none when the invoice date equals or follows that of the last invoice", async () => {
    const { finalisedOn, warningFor } = await workspace();
    await finalisedOn("2026-12-10");

    expect(await warningFor("2026-12-10")).toBeNull();
    expect(await warningFor("2026-12-11")).toBeNull();
  });

  it("is none while the series has no finalised invoice", async () => {
    const { warningFor } = await workspace();

    expect(await warningFor("2026-12-01")).toBeNull();
  });

  it("counts a credit note as an invoice of the series", async () => {
    const { actor, finalisedOn, warningFor } = await workspace();
    const invoice = await finalisedOn("2026-12-01");
    await creditInvoice(database, actor, invoice.id, render, "2026-12-15");

    expect(await warningFor("2026-12-10")).toEqual({ number: "2026-0002", invoiceDate: "2026-12-15" });
  });

  it("looks only at the series of the draft's invoice date when numbering by year", async () => {
    const { finalisedOn, warningFor } = await workspace();
    await finalisedOn("2026-12-10");

    expect(await warningFor("2027-01-05")).toBeNull();
  });

  it("looks only at the current prefix series, not at the one before a switch", async () => {
    const { actor, finalisedOn, warningFor } = await workspace();
    await changeInvoiceNumbering(database, actor, { prefix: "INV-" }, today);
    await finalisedOn("2026-12-20");
    expect(await warningFor("2026-12-01")).toEqual({ number: "INV-0001", invoiceDate: "2026-12-20" });

    await changeInvoiceNumbering(database, actor, { prefix: "NEW-" }, today);
    expect(await warningFor("2026-12-01")).toBeNull();
  });

  it("is not given for an invoice that is no longer a draft", async () => {
    const { finalisedOn, actor } = await workspace();
    const first = await finalisedOn("2026-12-20");
    const second = await finalisedOn("2026-12-01");

    expect((await getInvoice(database, actor, second.id, today)).laterInvoice).toBeNull();
    expect(first.number).toBe("2026-0001");
  });
});
