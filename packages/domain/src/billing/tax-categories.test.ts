import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { addDraftInvoiceLine } from "./add-draft-invoice-line";
import { changeDraftInvoiceLine } from "./change-draft-invoice-line";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import type { RenderInvoicePdf } from "./invoice-document";
import { listInvoices } from "./list-invoices";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const euros = (amount: number) => ({ amount, currency: "EUR" as const });
const render: RenderInvoicePdf = async () => new TextEncoder().encode(randomUUID());

async function draftIn({ defaultVatRate }: { defaultVatRate: string }) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate, taxName: "VAT", paymentTermDays: 30 });
  const client = await addClient(database, actor, {
    name: "Acme",
    street: "Keizersgracht 1",
    postalCode: "1015 CJ",
    city: "Amsterdam",
    country: "NL",
  });
  const website = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: euros(10000) });
  await addTimeEntry(database, actor, { projectId: website.id, date: "2026-11-02", duration: "2:00" });
  const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" });
  return { actor, draft };
}

describe("tax treatment and tax categories", () => {
  it("gives a new draft the standard treatment and its lines the standard category at a rate above zero", async () => {
    const { actor, draft } = await draftIn({ defaultVatRate: "21" });

    expect(draft.taxTreatment).toEqual({ kind: "standard" });
    expect(draft.lines.map((line) => line.taxCategory)).toEqual(["S"]);
    expect(await getInvoice(database, actor, draft.id)).toEqual(draft);
  });

  it("gives a line at a rate of zero the zero rated category", async () => {
    const { draft } = await draftIn({ defaultVatRate: "0" });

    expect(draft.lines.map((line) => line.taxCategory)).toEqual(["Z"]);
    expect(draft.totals.vat).toEqual([{ category: "Z", rate: 0, base: euros(20000), amount: euros(0) }]);
  });

  it("follows a change of a line's rate with its category, both ways", async () => {
    const { actor, draft } = await draftIn({ defaultVatRate: "21" });
    const lineId = draft.lines[0]!.id;

    const zeroRated = await changeDraftInvoiceLine(database, actor, draft.id, lineId, { vatRate: "0" });
    expect(zeroRated.lines[0]).toMatchObject({ vatRate: 0, taxCategory: "Z" });
    expect((await getInvoice(database, actor, draft.id)).lines[0]).toMatchObject({ taxCategory: "Z" });

    const standard = await changeDraftInvoiceLine(database, actor, draft.id, lineId, { vatRate: "9" });
    expect(standard.lines[0]).toMatchObject({ vatRate: 900, taxCategory: "S" });
  });

  it("gives an added line the category of its rate and keeps the totals of each category and rate apart", async () => {
    const { actor, draft } = await draftIn({ defaultVatRate: "21" });

    await addDraftInvoiceLine(database, actor, draft.id, { description: "Licence", quantity: "1", unitPrice: euros(1950), vatRate: "9" });
    await addDraftInvoiceLine(database, actor, draft.id, { description: "Book", quantity: "1", unitPrice: euros(1000), vatRate: "0" });
    const mixed = await addDraftInvoiceLine(database, actor, draft.id, {
      description: "Hosting",
      quantity: "1",
      unitPrice: euros(1002),
    });

    expect(mixed.lines.map(({ vatRate, taxCategory }) => [vatRate, taxCategory])).toEqual([
      [2100, "S"],
      [900, "S"],
      [0, "Z"],
      [2100, "S"],
    ]);
    expect(mixed.totals).toEqual({
      subtotal: euros(20000 + 1950 + 1000 + 1002),
      vat: [
        { category: "S", rate: 2100, base: euros(21002), amount: euros(4410) },
        { category: "S", rate: 900, base: euros(1950), amount: euros(176) },
        { category: "Z", rate: 0, base: euros(1000), amount: euros(0) },
      ],
      total: euros(23952 + 4410 + 176),
    });
  });

  it("keeps the treatment and categories of a finalised invoice and copies them to its credit note", async () => {
    const { actor, draft } = await draftIn({ defaultVatRate: "21" });
    await addDraftInvoiceLine(database, actor, draft.id, { description: "Book", quantity: "1", unitPrice: euros(1000), vatRate: "0" });
    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2026-12-01");

    const creditNote = await creditInvoice(database, actor, invoice.id, render, "2026-12-10");

    expect(invoice).toMatchObject({ taxTreatment: { kind: "standard" }, lines: [{ taxCategory: "S" }, { taxCategory: "Z" }] });
    expect(creditNote).toMatchObject({ taxTreatment: { kind: "standard" }, lines: [{ taxCategory: "S" }, { taxCategory: "Z" }] });
    expect((await getInvoice(database, actor, creditNote.id)).totals.vat).toEqual([
      { category: "S", rate: 2100, base: euros(-20000), amount: euros(-4200) },
      { category: "Z", rate: 0, base: euros(-1000), amount: euros(0) },
    ]);
    expect((await listInvoices(database, actor)).map((summary) => summary.total)).toEqual([euros(-25200), euros(25200)]);
  });

  it("records the treatment and the category of each line in the audit log", async () => {
    const { actor, draft } = await draftIn({ defaultVatRate: "21" });

    const [created] = await listAuditRecords(database, actor, draft.id);

    expect(created!.after).toMatchObject({ taxTreatment: { kind: "standard" }, lines: [{ taxCategory: "S" }] });
  });
});
