import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity, type Actor } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { addDraftInvoiceLine } from "./add-draft-invoice-line";
import { invalidFieldsOf } from "../../test/invalid-input";
import { listAuditRecords } from "../audit/list-audit-records";
import { changeDraftInvoiceLine } from "./change-draft-invoice-line";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { deleteDraftInvoiceLine } from "./delete-draft-invoice-line";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import type { RenderInvoicePdf } from "./invoice-document";
import { InvoiceFinalised, InvoiceNotFound } from "./invoice-errors";
import { reorderDraftInvoiceLines } from "./reorder-draft-invoice-lines";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const address = { street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const euros = (amount: number) => ({ amount, currency: "EUR" as const });
const render: RenderInvoicePdf = async () => new Uint8Array([1]);
const licence = { description: "Licence", quantity: "3", unitPrice: euros(2000), vatRate: "9" };
const discount = { description: "Discount", quantity: "1", unitPrice: euros(-1000), vatRate: "9" };

async function signUp() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
  return actor;
}

async function draftWithTwoLines(actor: Actor) {
  const client = await addClient(database, actor, { name: "Acme", ...address });
  const website = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: euros(11000) });
  const app = await addProject(database, actor, { clientId: client.id, name: "App", hourlyRate: euros(8000) });
  const entries = [
    await addTimeEntry(database, actor, { projectId: website.id, date: "2026-11-02", duration: "3:45", note: "Design" }),
    await addTimeEntry(database, actor, { projectId: app.id, date: "2026-11-04", duration: "1:00" }),
  ];
  const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" });
  return { draft, entries };
}

describe("addDraftInvoiceLine", () => {
  it("adds a manual line at the end with a quantity in thousandths, an amount rounded half up and the workspace VAT rate", async () => {
    const actor = await signUp();
    const { draft } = await draftWithTwoLines(actor);

    const added = await addDraftInvoiceLine(database, actor, draft.id, {
      description: "Licence",
      quantity: "2.5",
      unitPrice: euros(1999),
    });

    expect(added.lines).toHaveLength(3);
    expect(added.lines[2]).toEqual({
      id: expect.any(String),
      kind: "manual",
      description: "Licence",
      quantity: 2500,
      unitPrice: euros(1999),
      amount: euros(4998),
      vatRate: 2100,
      taxCategory: "S",
    });
    expect(added.totals).toEqual({
      subtotal: euros(8000 + 41250 + 4998),
      vat: [{ category: "S", rate: 2100, base: euros(54248), amount: euros(11392) }],
      total: euros(65640),
    });
    expect(await getInvoice(database, actor, draft.id)).toEqual(added);
  });

  it("takes a negative unit price as a discount that lowers the subtotal and the VAT of its rate", async () => {
    const actor = await signUp();
    const { draft } = await draftWithTwoLines(actor);

    await addDraftInvoiceLine(database, actor, draft.id, licence);
    const discounted = await addDraftInvoiceLine(database, actor, draft.id, discount);

    expect(discounted.lines[3]).toMatchObject({ kind: "manual", quantity: 1000, unitPrice: euros(-1000), amount: euros(-1000), vatRate: 900, taxCategory: "S" });
    expect(discounted.totals).toEqual({
      subtotal: euros(8000 + 41250 + 6000 - 1000),
      vat: [
        { category: "S", rate: 2100, base: euros(49250), amount: euros(10343) },
        { category: "S", rate: 900, base: euros(5000), amount: euros(450) },
      ],
      total: euros(54250 + 10343 + 450),
    });
  });

  it("rounds the amount of a quantity with decimals half up to the cent, also for a discount", async () => {
    const actor = await signUp();
    const { draft } = await draftWithTwoLines(actor);

    await addDraftInvoiceLine(database, actor, draft.id, { ...licence, quantity: "0.125", unitPrice: euros(1004) });
    const added = await addDraftInvoiceLine(database, actor, draft.id, { ...discount, quantity: "0.125", unitPrice: euros(-1004) });

    expect(added.lines.slice(2)).toMatchObject([
      { quantity: 125, amount: euros(126) },
      { quantity: 125, amount: euros(-126) },
    ]);
  });

  it("writes an audit record with the line it added", async () => {
    const actor = await signUp();
    const { draft } = await draftWithTwoLines(actor);

    const added = await addDraftInvoiceLine(database, actor, draft.id, licence);

    expect((await listAuditRecords(database, actor, draft.id)).at(-1)).toEqual({
      action: "invoice.line_added",
      actorUserId: actor.userId,
      occurredAt: expect.any(Date),
      subjectId: draft.id,
      before: null,
      after: {
        lineId: added.lines[2]!.id,
        kind: "manual",
        description: "Licence",
        quantity: 3000,
        unitPrice: euros(2000),
        amount: euros(6000),
        vatRate: 900,
        taxCategory: "S",
      },
    });
  });

  it("refuses a line without a description, with a quantity that is not above zero or has more than three decimals, a broken unit price or VAT rate", async () => {
    const actor = await signUp();
    const { draft } = await draftWithTwoLines(actor);
    const quantity = "Enter a quantity greater than 0 and at most 1000000, with at most three decimals.";

    expect(
      await invalidFieldsOf(
        addDraftInvoiceLine(database, actor, draft.id, {
          description: " ",
          quantity: "0",
          unitPrice: euros(10.5),
          vatRate: "101",
        }),
      ),
    ).toEqual({
      description: "Enter a description.",
      quantity,
      unitPrice: "A unit price is a whole number in the smallest unit of its currency, such as cents.",
      vatRate: "Enter a tax rate from 0 to 100, with at most two decimals.",
    });
    for (const wrong of ["1.2345", "-1", "abc", "1000000.001"]) {
      expect(await invalidFieldsOf(addDraftInvoiceLine(database, actor, draft.id, { ...licence, quantity: wrong }))).toEqual({
        quantity,
      });
    }
    expect(
      await invalidFieldsOf(
        addDraftInvoiceLine(database, actor, draft.id, { ...licence, quantity: "1000000", unitPrice: euros(1_000_000) }),
      ),
    ).toEqual({ unitPrice: "The unit price and quantity make the amount of this line too large." });
    expect((await getInvoice(database, actor, draft.id)).lines).toHaveLength(2);
  });

  it("does not add a line to a finalised invoice or to the draft of another workspace", async () => {
    const actor = await signUp();
    const { draft } = await draftWithTwoLines(actor);
    const stranger = await signUp();

    await expect(addDraftInvoiceLine(database, stranger, draft.id, licence)).rejects.toThrow(InvoiceNotFound);
    await finaliseInvoice(database, actor, draft.id, render, "2026-12-01");
    await expect(addDraftInvoiceLine(database, actor, draft.id, licence)).rejects.toThrow(InvoiceFinalised);
  });
});

describe("a manual line", () => {
  it("changes its description, quantity, unit price and VAT rate, and the amount and totals follow", async () => {
    const actor = await signUp();
    const { draft } = await draftWithTwoLines(actor);
    const added = await addDraftInvoiceLine(database, actor, draft.id, licence);
    const lineId = added.lines[2]!.id;

    const changed = await changeDraftInvoiceLine(database, actor, draft.id, lineId, {
      description: "Licences",
      quantity: "3.333",
      unitPrice: euros(1500),
      vatRate: "21",
    });

    expect(changed.lines[2]).toEqual({
      id: lineId,
      kind: "manual",
      description: "Licences",
      quantity: 3333,
      unitPrice: euros(1500),
      amount: euros(5000),
      vatRate: 2100,
      taxCategory: "S",
    });
    expect(changed.totals.subtotal).toEqual(euros(8000 + 41250 + 5000));
    expect(await getInvoice(database, actor, draft.id)).toEqual(changed);
    expect((await listAuditRecords(database, actor, draft.id)).at(-1)).toMatchObject({
      action: "invoice.line_changed",
      before: { lineId, kind: "manual", description: "Licence", quantity: 3000, unitPrice: euros(2000), vatRate: 900, taxCategory: "S" },
      after: { lineId, kind: "manual", description: "Licences", quantity: 3333, unitPrice: euros(1500), vatRate: 2100, taxCategory: "S" },
    });
  });

  it("has no hours or hourly rate, and a time line has no quantity or unit price", async () => {
    const actor = await signUp();
    const { draft } = await draftWithTwoLines(actor);
    const added = await addDraftInvoiceLine(database, actor, draft.id, licence);
    const [timeLine, , manualLine] = added.lines;

    expect(
      await invalidFieldsOf(changeDraftInvoiceLine(database, actor, draft.id, manualLine!.id, { duration: "1:00", rate: euros(100) })),
    ).toEqual({
      duration: "A manual line has a quantity, not hours.",
      rate: "A manual line has a unit price, not an hourly rate.",
    });
    expect(
      await invalidFieldsOf(
        changeDraftInvoiceLine(database, actor, draft.id, timeLine!.id, { quantity: "2", unitPrice: euros(100) }),
      ),
    ).toEqual({
      quantity: "A time line has hours, not a quantity.",
      unitPrice: "A time line has an hourly rate, not a unit price.",
    });
  });

  it("is deleted and reordered like other lines", async () => {
    const actor = await signUp();
    const { draft } = await draftWithTwoLines(actor);
    await addDraftInvoiceLine(database, actor, draft.id, licence);
    const added = await addDraftInvoiceLine(database, actor, draft.id, discount);
    const [app, website, licenceLine, discountLine] = added.lines.map((line) => line.id);

    const reordered = await reorderDraftInvoiceLines(database, actor, draft.id, [licenceLine!, app!, discountLine!, website!]);
    const deleted = await deleteDraftInvoiceLine(database, actor, draft.id, discountLine!);

    expect(reordered.lines.map((line) => line.description)).toEqual(["Licence", "App", "Discount", "Website"]);
    expect(deleted.lines.map((line) => line.description)).toEqual(["Licence", "App", "Website"]);
    expect(deleted.totals.subtotal).toEqual(euros(6000 + 8000 + 41250));
    expect((await listAuditRecords(database, actor, draft.id)).at(-1)).toMatchObject({
      action: "invoice.line_deleted",
      before: { lineId: discountLine, kind: "manual", quantity: 1000, unitPrice: euros(-1000), timeEntryIds: [] },
      after: null,
    });
  });

  it("is finalised as it is and credited with a negated quantity and amount", async () => {
    const actor = await signUp();
    const { draft } = await draftWithTwoLines(actor);
    await addDraftInvoiceLine(database, actor, draft.id, discount);
    const finalised = await finaliseInvoice(database, actor, draft.id, render, "2026-12-01");

    const creditNote = await creditInvoice(database, actor, draft.id, render, "2026-12-05");

    expect(finalised.lines[2]).toMatchObject({ kind: "manual", quantity: 1000, amount: euros(-1000) });
    expect(creditNote.lines[2]).toEqual({
      id: expect.any(String),
      kind: "manual",
      description: "Discount",
      quantity: -1000,
      unitPrice: euros(-1000),
      amount: euros(1000),
      vatRate: 900,
      taxCategory: "S",
    });
    expect(creditNote.totals.subtotal).toEqual(euros(-(8000 + 41250 - 1000)));
    expect(await getInvoice(database, actor, creditNote.id)).toMatchObject({ lines: creditNote.lines });
  });
});
