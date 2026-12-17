import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, eq, inWorkspace, invoiceLines, invoices } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient, type NewClient } from "../tracking/add-client";
import { changeClient } from "../tracking/change-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { createDraftInvoice } from "./create-draft-invoice";
import { getInvoice } from "./get-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import { addDraftInvoiceLine } from "./add-draft-invoice-line";
import { changeDraftInvoiceLine } from "./change-draft-invoice-line";
import type { RenderInvoicePdf } from "./invoice-document";
import { listAuditRecords } from "../audit/list-audit-records";
import { ClientVatNumberMissing } from "./invoice-errors";
import { clientsWithDetails } from "../../test/admin-view";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const workspace = {
  companyName: "Studio",
  country: "NL",
  vatNumber: "NL123456789B01",
  taxName: "VAT",
  defaultVatRate: "21",
  paymentTermDays: 30,
};

async function signUp(country = "NL") {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, { ...workspace, country });
  return actor;
}

const berlin = { name: "Berlin GmbH", street: "Hauptstrasse 1", postalCode: "10115", city: "Berlin", country: "DE", vatNumber: "DE123456789" };

const render: RenderInvoicePdf = async () => new TextEncoder().encode(randomUUID());

const euros = (amount: number) => ({ amount, currency: "EUR" as const });

async function draftFor(actor: Awaited<ReturnType<typeof signUp>>, client: NewClient) {
  const added = await addClient(database, actor, client);
  const website = await addProject(database, actor, { clientId: added.id, name: "Website", hourlyRate: euros(10000) });
  await addTimeEntry(database, actor, { projectId: website.id, date: "2026-11-02", duration: "2:00" });
  const draft = await createDraftInvoice(database, actor, { clientId: added.id, from: "2026-11-01", to: "2026-11-30" });
  return { client: added, draft };
}

describe("the suggested tax treatment of clients", () => {
  it("is shown for each client in the list and when a client is added or changed", async () => {
    const actor = await signUp();

    const added = await addClient(database, actor, berlin);
    const domestic = await addClient(database, actor, { ...berlin, name: "Amsterdam B.V.", country: "NL" });
    const american = await addClient(database, actor, { ...berlin, name: "New York Inc.", country: "US", vatNumber: null });

    expect(added.suggestedTaxTreatment).toEqual({ kind: "reverse_charge" });
    expect(domestic.suggestedTaxTreatment).toEqual({ kind: "standard" });
    expect(american.suggestedTaxTreatment).toEqual({ kind: "outside_scope" });
    expect((await clientsWithDetails(database, actor)).map(({ name, suggestedTaxTreatment }) => [name, suggestedTaxTreatment.kind])).toEqual([
      ["Amsterdam B.V.", "standard"],
      ["Berlin GmbH", "reverse_charge"],
      ["New York Inc.", "outside_scope"],
    ]);

    const withoutVatNumber = await changeClient(database, actor, added.id, { ...berlin, vatNumber: null });
    expect(withoutVatNumber.suggestedTaxTreatment).toEqual({ kind: "standard" });
  });

  it("follows the workspace's country", async () => {
    const actor = await signUp("US");
    await addClient(database, actor, berlin);

    expect((await clientsWithDetails(database, actor))[0]!.suggestedTaxTreatment).toEqual({ kind: "standard" });

    await updateWorkspaceSettings(database, actor, workspace);
    expect((await clientsWithDetails(database, actor))[0]!.suggestedTaxTreatment).toEqual({ kind: "reverse_charge" });
  });
});

describe("a draft under its client's tax treatment", () => {
  it.each([
    ["reverse_charge", berlin, "AE"],
    ["outside_scope", { ...berlin, country: "US" }, "O"],
  ] as const)("takes %s and gives every line no tax and its category", async (kind, client, category) => {
    const actor = await signUp();

    const { draft } = await draftFor(actor, client);

    expect(draft.taxTreatment).toEqual({ kind });
    expect(draft.lines.map(({ vatRate, taxCategory }) => [vatRate, taxCategory])).toEqual([[0, category]]);
    expect(draft.totals).toEqual({
      subtotal: euros(20000),
      vat: [{ category, rate: 0, base: euros(20000), amount: euros(0) }],
      total: euros(20000),
    });
    expect(await getInvoice(database, actor, draft.id)).toEqual(draft);
  });

  it("takes standard for a client in the workspace's own country", async () => {
    const actor = await signUp();

    const { draft } = await draftFor(actor, { ...berlin, country: "NL" });

    expect(draft.taxTreatment).toEqual({ kind: "standard" });
    expect(draft.lines.map(({ vatRate, taxCategory }) => [vatRate, taxCategory])).toEqual([[2100, "S"]]);
  });
});

describe("a draft following its client's tax treatment", () => {
  it("follows a change of the client while it is a draft, and keeps its treatment once finalised", async () => {
    const actor = await signUp();
    const { client, draft } = await draftFor(actor, berlin);
    const finalisedEarlier = await finaliseInvoice(database, actor, draft.id, render, "2026-12-01");
    const { draft: open } = await draftFor(actor, { ...berlin, name: "Berlin Zwei GmbH" });
    await addTimeEntry(database, actor, {
      projectId: (await addProject(database, actor, { clientId: client.id, name: "App", hourlyRate: euros(10000) })).id,
      date: "2026-12-02",
      duration: "1:00",
    });
    const later = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-12-01", to: "2026-12-31" });

    await changeClient(database, actor, client.id, { ...berlin, vatNumber: null });

    const standard = await getInvoice(database, actor, later.id);
    expect(standard.taxTreatment).toEqual({ kind: "standard" });
    expect(standard.lines.map(({ vatRate, taxCategory }) => [vatRate, taxCategory])).toEqual([[2100, "S"]]);
    expect(standard.totals.total).toEqual(euros(12100));
    expect((await getInvoice(database, actor, finalisedEarlier.id)).taxTreatment).toEqual({ kind: "reverse_charge" });
    expect((await getInvoice(database, actor, finalisedEarlier.id)).lines[0]).toMatchObject({ vatRate: 0, taxCategory: "AE" });
    expect((await getInvoice(database, actor, open.id)).taxTreatment).toEqual({ kind: "reverse_charge" });

    await changeClient(database, actor, client.id, { ...berlin, country: "US" });

    const outsideScope = await getInvoice(database, actor, later.id);
    expect(outsideScope.taxTreatment).toEqual({ kind: "outside_scope" });
    expect(outsideScope.lines.map(({ vatRate, taxCategory }) => [vatRate, taxCategory])).toEqual([[0, "O"]]);
  });

  it("takes its client's treatment when it is finalised, also when it was stored before treatments were suggested", async () => {
    const actor = await signUp();
    const { draft } = await draftFor(actor, berlin);
    await inWorkspace(database, actor.workspaceId, async (transaction) => {
      await transaction.update(invoices).set({ taxTreatment: "standard" }).where(eq(invoices.id, draft.id));
      await transaction.update(invoiceLines).set({ vatRateBasisPoints: 2100, taxCategory: "S" }).where(eq(invoiceLines.invoiceId, draft.id));
    });

    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2026-12-01");

    expect(invoice.taxTreatment).toEqual({ kind: "reverse_charge" });
    expect(invoice.lines[0]).toMatchObject({ vatRate: 0, taxCategory: "AE" });
    expect(invoice.totals.total).toEqual(euros(20000));
  });

  it("follows a change of the workspace's country", async () => {
    const actor = await signUp();
    const { draft } = await draftFor(actor, berlin);

    await updateWorkspaceSettings(database, actor, { ...workspace, country: "DE" });

    const domestic = await getInvoice(database, actor, draft.id);
    expect(domestic.taxTreatment).toEqual({ kind: "standard" });
    expect(domestic.lines[0]).toMatchObject({ vatRate: 2100, taxCategory: "S" });
  });

  it("leaves the drafts of another workspace alone", async () => {
    const actor = await signUp();
    const stranger = await signUp();
    const { draft } = await draftFor(stranger, berlin);

    await updateWorkspaceSettings(database, actor, { ...workspace, country: "DE" });

    expect((await getInvoice(database, stranger, draft.id)).taxTreatment).toEqual({ kind: "reverse_charge" });
    expect(await listAuditRecords(database, stranger, draft.id)).toHaveLength(1);
  });

  it("records the change of a draft's treatment in the audit log", async () => {
    const actor = await signUp();
    const { client, draft } = await draftFor(actor, berlin);

    await changeClient(database, actor, client.id, { ...berlin, vatNumber: null });

    const records = await listAuditRecords(database, actor, draft.id);
    expect(records.at(-1)).toMatchObject({
      action: "invoice.tax_treatment_changed",
      before: { taxTreatment: { kind: "reverse_charge" }, lines: [{ vatRate: 0, taxCategory: "AE" }] },
      after: { taxTreatment: { kind: "standard" }, lines: [{ vatRate: 2100, taxCategory: "S" }] },
    });
  });
});

describe("the rate of a line under reverse charge", () => {
  it("cannot be changed, while the rest of the line can", async () => {
    const actor = await signUp();
    const { draft } = await draftFor(actor, berlin);
    const lineId = draft.lines[0]!.id;

    await expect(changeDraftInvoiceLine(database, actor, draft.id, lineId, { vatRate: "21" })).rejects.toMatchObject({
      fields: { vatRate: "Lines have no tax under reverse charge, so the rate cannot be changed." },
    });
    const changed = await changeDraftInvoiceLine(database, actor, draft.id, lineId, { description: "Website build", vatRate: "0" });
    expect(changed.lines[0]).toMatchObject({ description: "Website build", vatRate: 0, taxCategory: "AE" });
  });

  it("is zero for an added line, which cannot be added with another rate", async () => {
    const actor = await signUp();
    const { draft } = await draftFor(actor, { ...berlin, country: "US" });
    const licence = { description: "Licence", quantity: "1", unitPrice: euros(5000) };

    const added = await addDraftInvoiceLine(database, actor, draft.id, licence);

    expect(added.lines[1]).toMatchObject({ vatRate: 0, taxCategory: "O" });
    expect(added.totals.vat).toEqual([{ category: "O", rate: 0, base: euros(25000), amount: euros(0) }]);
    await expect(addDraftInvoiceLine(database, actor, draft.id, { ...licence, vatRate: "9" })).rejects.toMatchObject({
      fields: { vatRate: "Lines have no tax outside the scope of EU VAT, so the rate cannot be changed." },
    });
  });
});

describe("a client's fixed tax treatment", () => {
  it("wins over the suggestion, and clearing it returns to the suggestion", async () => {
    const actor = await signUp();
    const { client, draft } = await draftFor(actor, { ...berlin, fixedTaxTreatment: { kind: "standard" } });

    expect(client).toMatchObject({ fixedTaxTreatment: { kind: "standard" }, suggestedTaxTreatment: { kind: "reverse_charge" } });
    expect(draft.taxTreatment).toEqual({ kind: "standard" });
    expect(draft.lines[0]).toMatchObject({ vatRate: 2100, taxCategory: "S" });

    const cleared = await changeClient(database, actor, client.id, { ...berlin, fixedTaxTreatment: null });

    expect(cleared.fixedTaxTreatment).toBeNull();
    expect((await clientsWithDetails(database, actor))[0]).toMatchObject({
      fixedTaxTreatment: null,
      suggestedTaxTreatment: { kind: "reverse_charge" },
    });
    expect((await getInvoice(database, actor, draft.id)).taxTreatment).toEqual({ kind: "reverse_charge" });
  });

  it("exempts the open drafts with the reason as their mention, and leaves finalised invoices alone", async () => {
    const actor = await signUp();
    const { client, draft } = await draftFor(actor, { ...berlin, country: "NL" });
    await finaliseInvoice(database, actor, draft.id, render, "2026-12-01");
    const finalised = await getInvoice(database, actor, draft.id);
    const { draft: open } = await draftFor(actor, { ...berlin, name: "Berlin Zwei GmbH", country: "NL" });
    const exempt = { kind: "exempt", reason: "  Medical care under article 11 of the VAT Act  " } as const;

    const changed = await changeClient(database, actor, client.id, { ...berlin, country: "NL", fixedTaxTreatment: exempt });
    const reopened = await changeClient(database, actor, open.client.id, {
      ...berlin,
      name: "Berlin Zwei GmbH",
      country: "NL",
      fixedTaxTreatment: exempt,
    });

    const reason = "Medical care under article 11 of the VAT Act";
    expect(changed.fixedTaxTreatment).toEqual({ kind: "exempt", reason });
    expect(reopened.fixedTaxTreatment).toEqual({ kind: "exempt", reason });
    const exempted = await getInvoice(database, actor, open.id);
    expect(exempted.taxTreatment).toEqual({ kind: "exempt", reason });
    expect(exempted.lines.map(({ vatRate, taxCategory }) => [vatRate, taxCategory])).toEqual([[0, "E"]]);
    expect(exempted.totals).toEqual({
      subtotal: euros(20000),
      vat: [{ category: "E", rate: 0, base: euros(20000), amount: euros(0) }],
      total: euros(20000),
    });
    expect(exempted.taxMention).toBe(`Exempt from VAT: ${reason}`);
    expect(await getInvoice(database, actor, draft.id)).toEqual(finalised);
  });

  it("needs a reason when it is exempt", async () => {
    const actor = await signUp();

    await expect(addClient(database, actor, { ...berlin, fixedTaxTreatment: { kind: "exempt", reason: " " } })).rejects.toMatchObject({
      fields: { fixedTaxTreatment: "An exempt treatment needs the reason that goes on the invoice." },
    });
  });

  it("records a change of the fixed treatment in the audit log", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, berlin);

    await changeClient(database, actor, client.id, { ...berlin, fixedTaxTreatment: { kind: "outside_scope" } });
    await changeClient(database, actor, client.id, berlin);

    const records = await listAuditRecords(database, actor, client.id);
    expect(records.map(({ action, before, after }) => [action, before, after])).toEqual([
      ["client.added", null, expect.objectContaining({ fixedTaxTreatment: null })],
      ["client.changed", expect.objectContaining({ fixedTaxTreatment: null }), expect.objectContaining({ fixedTaxTreatment: { kind: "outside_scope" } })],
      ["client.changed", expect.objectContaining({ fixedTaxTreatment: { kind: "outside_scope" } }), expect.objectContaining({ fixedTaxTreatment: null })],
    ]);
  });

  it("cannot be changed in another workspace", async () => {
    const actor = await signUp();
    const stranger = await signUp();
    const client = await addClient(database, stranger, berlin);

    await expect(changeClient(database, actor, client.id, { ...berlin, fixedTaxTreatment: { kind: "standard" } })).rejects.toThrow();
    expect((await clientsWithDetails(database, stranger))[0]!.fixedTaxTreatment).toBeNull();
  });
});

describe("finalising a reverse charge draft", () => {
  const withoutVatNumber = { ...berlin, vatNumber: null, fixedTaxTreatment: { kind: "reverse_charge" as const } };

  it("is refused while the client has no VAT number, and works once it is added", async () => {
    const actor = await signUp();
    const { client, draft } = await draftFor(actor, withoutVatNumber);

    await expect(finaliseInvoice(database, actor, draft.id, render, "2026-12-01")).rejects.toBeInstanceOf(ClientVatNumberMissing);
    expect((await getInvoice(database, actor, draft.id)).status).toBe("draft");

    await changeClient(database, actor, client.id, { ...withoutVatNumber, vatNumber: "DE123456789" });

    expect((await finaliseInvoice(database, actor, draft.id, render, "2026-12-01")).status).toBe("finalised");
  });

  it("does not block other treatments without a VAT number", async () => {
    const actor = await signUp();
    const { draft } = await draftFor(actor, { ...withoutVatNumber, fixedTaxTreatment: { kind: "outside_scope" } });

    expect((await finaliseInvoice(database, actor, draft.id, render, "2026-12-01")).status).toBe("finalised");
  });

  it("suggests standard to every client once the workspace country is cleared", async () => {
    const actor = await signUp("NL");
    await addClient(database, actor, berlin);
    expect((await clientsWithDetails(database, actor))[0]!.suggestedTaxTreatment).toEqual({ kind: "reverse_charge" });

    await updateWorkspaceSettings(database, actor, { ...workspace, country: null });

    expect((await clientsWithDetails(database, actor))[0]!.suggestedTaxTreatment).toEqual({ kind: "standard" });
  });
});
