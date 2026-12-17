import { createHash, randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, eq, inWorkspace, invoicePdfs, invoices, invoiceXmls, type Transaction } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity, type Actor } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import { getInvoiceXml } from "./get-invoice-xml";
import type { RenderInvoicePdf } from "./invoice-document";
import { InvoiceNotFound, InvoiceXmlNotFound } from "./invoice-errors";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const renderedAs: RenderInvoicePdf = async ({ invoice }) => new TextEncoder().encode(`${invoice.status} ${invoice.number} ${randomUUID()}`);

const decoded = (content: Uint8Array) => new TextDecoder().decode(content);

const sha256Of = (content: Uint8Array) => createHash("sha256").update(content).digest("hex");

async function workspace() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, {
    companyName: "Studio",
    legalName: "Studio B.V.",
    street: "Herengracht 2",
    postalCode: "1015 BA",
    city: "Amsterdam",
    country: "NL",
    vatNumber: "NL123456789B01",
    companyRegistrationNumber: "12345678",
    iban: "NL91 ABNA 0417 1643 00",
    defaultVatRate: "21",
    taxName: "VAT",
    paymentTermDays: 30,
  });
  const client = await addClient(database, actor, {
    name: "Brasserie",
    street: "Grote Markt 1",
    postalCode: "1000",
    city: "Brussel",
    country: "BE",
    vatNumber: "BE0123456749",
    buyerReference: "PO-118",
  });
  const project = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } });
  return { actor, clientId: client.id, projectId: project.id };
}

async function draftIn({ actor, clientId, projectId }: Awaited<ReturnType<typeof workspace>>, date = "2026-11-03") {
  await addTimeEntry(database, actor, { projectId, date, duration: "1:30" });
  return createDraftInvoice(database, actor, { clientId, from: date, to: date }, "2026-12-10");
}

function finalise(actor: Actor, invoiceId: string) {
  return finaliseInvoice(database, actor, invoiceId, renderedAs, "2026-12-10");
}

function moveToGermany(actor: Actor, contact: { contactName?: string; contactPhone?: string; contactEmail?: string }) {
  return updateWorkspaceSettings(database, actor, {
    companyName: "Studio",
    legalName: "Studio GmbH",
    street: "Torstrasse 1",
    postalCode: "10119",
    city: "Berlin",
    country: "DE",
    vatNumber: "DE123456789",
    defaultVatRate: "19",
    taxName: "USt",
    paymentTermDays: 30,
    ...contact,
  });
}

describe("the e-invoice of a finalised invoice", () => {
  it("is made at finalising as Peppol BIS XML for the seller and client, and stored with its hash, format and rules version", async () => {
    const ours = await workspace();
    const invoice = await finalise(ours.actor, (await draftIn(ours)).id);

    const { content } = await getInvoiceXml(database, ours.actor, invoice.id);

    const xml = decoded(content);
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"/);
    expect(xml).toContain("<cbc:ID>2026-0001</cbc:ID>");
    expect(xml).toContain('<cbc:EndpointID schemeID="0106">12345678</cbc:EndpointID>');
    expect(xml).toContain('<cbc:EndpointID schemeID="0208">0123456749</cbc:EndpointID>');
    expect(xml).toContain("<cbc:BuyerReference>PO-118</cbc:BuyerReference>");
    expect(xml).toContain("<cbc:ID>NL91ABNA0417164300</cbc:ID>");
    expect(xml).toContain("<cbc:TaxExemptionReasonCode>VATEX-EU-AE</cbc:TaxExemptionReasonCode>");
    const eInvoice = { format: "peppol-bis-3", rulesVersion: "3.0.22", sha256: sha256Of(content) };
    expect(invoice.eInvoice).toEqual(eInvoice);
    expect((await getInvoice(database, ours.actor, invoice.id, "2027-01-15")).eInvoice).toEqual(eInvoice);
    const [record] = (await listAuditRecords(database, ours.actor, invoice.id)).filter(({ action }) => action === "invoice.finalised");
    expect(record!.after).toMatchObject({ xmlSha256: eInvoice.sha256 });
  });

  it("is served as the stored bytes, unchanged when the workspace and client details change later", async () => {
    const ours = await workspace();
    const invoice = await finalise(ours.actor, (await draftIn(ours)).id);
    const before = await getInvoiceXml(database, ours.actor, invoice.id);

    await updateWorkspaceSettings(database, ours.actor, { companyName: "Studio Renamed", country: "BE", defaultVatRate: "6", taxName: "BTW", paymentTermDays: 30 });

    const after = await getInvoiceXml(database, ours.actor, invoice.id);
    expect(after.content).toEqual(before.content);
    expect(after.invoice).toMatchObject({ id: invoice.id, status: "finalised", number: "2026-0001" });
  });

  it("is made for a credit note when an invoice is credited, referencing the invoice it credits", async () => {
    const ours = await workspace();
    const invoice = await finalise(ours.actor, (await draftIn(ours)).id);

    const creditNote = await creditInvoice(database, ours.actor, invoice.id, renderedAs, "2026-12-15");

    const { content } = await getInvoiceXml(database, ours.actor, creditNote.id);
    const xml = decoded(content);
    expect(xml).toContain('<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"');
    expect(xml).toContain("<cac:InvoiceDocumentReference>\n      <cbc:ID>2026-0001</cbc:ID>\n      <cbc:IssueDate>2026-12-10</cbc:IssueDate>");
    expect(creditNote.eInvoice).toEqual({ format: "peppol-bis-3", rulesVersion: "3.0.22", sha256: sha256Of(content) });
    expect((await getInvoice(database, ours.actor, creditNote.id, "2026-12-15")).eInvoice).toEqual(creditNote.eInvoice);
    expect((await getInvoice(database, ours.actor, invoice.id, "2026-12-15")).eInvoice).toEqual(invoice.eInvoice);
  });

  it("is still made when the client has no Peppol identifier", async () => {
    const ours = await workspace();
    const client = await addClient(database, ours.actor, { name: "Initech", street: "1 Main Street", postalCode: "94016", city: "San Francisco", country: "US" });
    const project = await addProject(database, ours.actor, { clientId: client.id, name: "App", hourlyRate: { amount: 10000, currency: "EUR" } });
    const invoice = await finalise(ours.actor, (await draftIn({ ...ours, clientId: client.id, projectId: project.id })).id);

    const xml = decoded((await getInvoiceXml(database, ours.actor, invoice.id)).content);

    expect(xml).toContain("<cbc:Name>Initech</cbc:Name>");
    expect(xml.match(/<cbc:EndpointID/g)).toHaveLength(1);
  });

  it("is an XRechnung for a workspace in Germany, with the seller contact when it has one", async () => {
    const ours = await workspace();
    await moveToGermany(ours.actor, {
      contactName: "Sam de Vries",
      contactPhone: "+49 30 1234567",
      contactEmail: "billing@studio.example",
    });
    const invoice = await finalise(ours.actor, (await draftIn(ours)).id);
    const creditNote = await creditInvoice(database, ours.actor, invoice.id, renderedAs, "2026-12-15");

    const xml = decoded((await getInvoiceXml(database, ours.actor, invoice.id)).content);

    expect(xml).toContain("<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>");
    expect(xml).toContain("<cbc:ElectronicMail>billing@studio.example</cbc:ElectronicMail>");
    expect(invoice.eInvoice).toMatchObject({ format: "xrechnung-3", rulesVersion: "3.0.2" });
    expect(creditNote.eInvoice).toMatchObject({ format: "xrechnung-3" });
  });

  it("lets a German workspace finalise without a seller contact, and tells the draft it will miss it", async () => {
    const ours = await workspace();
    await moveToGermany(ours.actor, {});
    const draft = await draftIn(ours);

    const shown = await getInvoice(database, ours.actor, draft.id, "2026-12-10");
    expect(shown).toMatchObject({ eInvoiceFormat: "xrechnung-3", sellerContactMissing: true });

    const invoice = await finalise(ours.actor, draft.id);
    expect(invoice.eInvoice).toMatchObject({ format: "xrechnung-3" });
  });

  it("tells a draft of a workspace elsewhere that Peppol BIS applies", async () => {
    const ours = await workspace();
    const draft = await draftIn(ours);

    expect(await getInvoice(database, ours.actor, draft.id, "2026-12-10")).toMatchObject({ eInvoiceFormat: "peppol-bis-3" });
  });

  it("does not exist for a draft", async () => {
    const ours = await workspace();
    const draft = await draftIn(ours);

    await expect(getInvoiceXml(database, ours.actor, draft.id)).rejects.toThrow(InvoiceXmlNotFound);
    expect((await getInvoice(database, ours.actor, draft.id, "2026-12-10")).eInvoice).toBeNull();
  });

  it("does not exist for an invoice finalised before e-invoices were made", async () => {
    const ours = await workspace();
    const draft = await draftIn(ours);
    await inWorkspace(database, ours.actor.workspaceId, async (transaction) => {
      await transaction
        .update(invoices)
        .set({ status: "finalised", number: "2026-0099", invoiceDate: "2026-12-10", dueDate: "2026-12-24", taxName: "VAT" })
        .where(eq(invoices.id, draft.id));
      await transaction.insert(invoicePdfs).values({ workspaceId: ours.actor.workspaceId, invoiceId: draft.id, content: new Uint8Array([1]), sha256: "0".repeat(64) });
    });

    await expect(getInvoiceXml(database, ours.actor, draft.id)).rejects.toThrow(InvoiceXmlNotFound);
    expect((await getInvoice(database, ours.actor, draft.id, "2026-12-10")).eInvoice).toBeNull();
  });

  it("cannot be read by another workspace", async () => {
    const ours = await workspace();
    const theirs = await workspace();
    const invoice = await finalise(ours.actor, (await draftIn(ours)).id);

    await expect(getInvoiceXml(database, theirs.actor, invoice.id)).rejects.toThrow(InvoiceNotFound);
    const rows = await inWorkspace(database, theirs.actor.workspaceId, (transaction) =>
      transaction.select().from(invoiceXmls).where(eq(invoiceXmls.invoiceId, invoice.id)),
    );
    expect(rows).toEqual([]);
  });

  it("cannot be changed or deleted by a direct query as the application role", async () => {
    const ours = await workspace();
    const invoice = await finalise(ours.actor, (await draftIn(ours)).id);
    const before = await getInvoiceXml(database, ours.actor, invoice.id);
    const attempts = [
      (transaction: Transaction) => transaction.update(invoiceXmls).set({ content: new Uint8Array([1]) }).where(eq(invoiceXmls.invoiceId, invoice.id)),
      (transaction: Transaction) => transaction.update(invoiceXmls).set({ sha256: "0".repeat(64) }).where(eq(invoiceXmls.invoiceId, invoice.id)),
      (transaction: Transaction) => transaction.delete(invoiceXmls).where(eq(invoiceXmls.invoiceId, invoice.id)),
    ];

    for (const attempt of attempts) {
      await expect(inWorkspace(database, ours.actor.workspaceId, attempt)).rejects.toMatchObject({
        cause: { message: expect.stringMatching(/cannot be changed or deleted/) },
      });
    }
    expect((await getInvoiceXml(database, ours.actor, invoice.id)).content).toEqual(before.content);
  });

  it("cannot be stored for a draft by a direct query as the application role", async () => {
    const ours = await workspace();
    const draft = await draftIn(ours);

    await expect(
      inWorkspace(database, ours.actor.workspaceId, (transaction) =>
        transaction.insert(invoiceXmls).values({
          workspaceId: ours.actor.workspaceId,
          invoiceId: draft.id,
          content: new Uint8Array([1]),
          sha256: "0".repeat(64),
          format: "peppol-bis-3",
          rulesVersion: "3.0.22",
        }),
      ),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/a draft cannot get one/) } });
  });
});
