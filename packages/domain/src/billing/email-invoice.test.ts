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
import { changeClient } from "../tracking/change-client";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { emailInvoice, getInvoiceEmail } from "./email-invoice";
import { fakeEmailTransport } from "./fake-email-transport";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import { getInvoicePdf } from "./get-invoice-pdf";
import { getInvoiceXml } from "./get-invoice-xml";
import type { RenderInvoicePdf } from "./invoice-document";
import { DraftNotEmailable, EmailNotConfigured, InvoiceEmailNotSent, InvoiceNotFound } from "./invoice-errors";
import { InvalidInput } from "../invalid-input";
import type { Language } from "./language";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const renderedAs: RenderInvoicePdf = async () => new TextEncoder().encode(randomUUID());

const ghent = {
  companyName: "Gent Studio BV",
  street: "Veldstraat 1",
  postalCode: "9000",
  city: "Gent",
  country: "BE",
  vatNumber: "BE0123456749",
  defaultVatRate: "21",
  taxName: "BTW",
  paymentTermDays: 30,
  invoiceEmailAddress: "billing@gentstudio.example",
};

const antwerp = {
  name: "Antwerpen NV",
  street: "Meir 1",
  postalCode: "2000",
  city: "Antwerpen",
  country: "BE",
  vatNumber: "BE0987654321",
  language: "nl" as Language,
  invoiceEmailAddresses: ["finance@antwerpen.example", "ap@antwerpen.example"],
};

async function draftInvoice(client: Partial<typeof antwerp> & { attachEInvoice?: boolean } = {}) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, ghent);
  const { id: clientId } = await addClient(database, actor, { ...antwerp, ...client });
  const project = await addProject(database, actor, { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-03", duration: "2:00" });
  const draft = await createDraftInvoice(database, actor, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
  return { actor, clientId, draftId: draft.id };
}

async function finalisedInvoice(client: Partial<typeof antwerp> & { attachEInvoice?: boolean } = {}) {
  const { actor, clientId, draftId } = await draftInvoice(client);
  const invoice = await finaliseInvoice(database, actor, draftId, renderedAs, "2026-12-01");
  return { actor, clientId, invoiceId: invoice.id, number: invoice.number! };
}

const recipients = ["finance@antwerpen.example"];

describe("emailInvoice", () => {
  it("emails a finalised invoice from Huygen's address in the workspace's name, with replies to the workspace", async () => {
    const transport = fakeEmailTransport({ sendingAddress: "invoices@huygen.example" });
    const { actor, invoiceId, number } = await finalisedInvoice();

    await emailInvoice(database, actor, invoiceId, { recipients, extraLine: null }, transport, "2026-12-02");

    const [email] = transport.sentEmails();
    expect(email).toMatchObject({
      from: { name: "Gent Studio BV", address: "invoices@huygen.example" },
      replyTo: "billing@gentstudio.example",
      to: recipients,
      subject: `Factuur ${number} van Gent Studio BV`,
    });
    expect(email!.text).toContain(`In de bijlage vindt u factuur ${number} van € 242,00, te betalen uiterlijk 31 december 2026.`);
  });

  it("attaches the stored PDF, and no e-invoice when the client has that turned off", async () => {
    const transport = fakeEmailTransport();
    const { actor, invoiceId, number } = await finalisedInvoice();

    await emailInvoice(database, actor, invoiceId, { recipients, extraLine: null }, transport, "2026-12-02");

    const { content } = await getInvoicePdf(database, actor, invoiceId, renderedAs, "2026-12-02");
    expect(transport.sentEmails()[0]!.attachments).toEqual([
      { filename: `Factuur-${number}.pdf`, contentType: "application/pdf", content },
    ]);
  });

  it("attaches the stored e-invoice too when the client has it turned on", async () => {
    const transport = fakeEmailTransport();
    const { actor, invoiceId, number } = await finalisedInvoice({ attachEInvoice: true });

    await emailInvoice(database, actor, invoiceId, { recipients, extraLine: null }, transport, "2026-12-02");

    const { content } = await getInvoiceXml(database, actor, invoiceId);
    expect(transport.sentEmails()[0]!.attachments.map(({ filename }) => filename)).toEqual([`Factuur-${number}.pdf`, `Factuur-${number}.xml`]);
    expect(transport.sentEmails()[0]!.attachments[1]).toEqual({ filename: `Factuur-${number}.xml`, contentType: "application/xml", content });
  });

  it("adds an email send with its recipients, which makes the invoice sent", async () => {
    const transport = fakeEmailTransport();
    const { actor, invoiceId } = await finalisedInvoice();
    const chosen = ["someone.else@antwerpen.example", "ap@antwerpen.example"];

    const sent = await emailInvoice(database, actor, invoiceId, { recipients: chosen, extraLine: null }, transport, "2026-12-02");

    expect(sent.progress).toBe("sent");
    expect(sent.sends).toEqual([{ id: expect.any(String), method: "email", occurredAt: expect.any(Date), recipients: chosen }]);
    expect(transport.sentEmails()[0]!.to).toEqual(chosen);
  });

  it("leaves the client's invoice email addresses as they are when the recipients differ", async () => {
    const transport = fakeEmailTransport();
    const { actor, invoiceId } = await finalisedInvoice();

    await emailInvoice(database, actor, invoiceId, { recipients: ["other@example.com"], extraLine: null }, transport, "2026-12-02");

    expect((await getInvoiceEmail(database, actor, invoiceId, transport)).recipients).toEqual(antwerp.invoiceEmailAddresses);
  });

  it("adds the extra line to the text", async () => {
    const transport = fakeEmailTransport();
    const { actor, invoiceId } = await finalisedInvoice();

    await emailInvoice(database, actor, invoiceId, { recipients, extraLine: "  Bedankt voor de samenwerking.  " }, transport, "2026-12-02");

    expect(transport.sentEmails()[0]!.text).toContain("31 december 2026.\n\nBedankt voor de samenwerking.\n\nMet vriendelijke groet,");
  });

  it("emails a credit note in its own wording", async () => {
    const transport = fakeEmailTransport();
    const { actor, invoiceId, number } = await finalisedInvoice({ language: "en" });
    const creditNote = await creditInvoice(database, actor, invoiceId, renderedAs, "2026-12-03");

    const sent = await emailInvoice(database, actor, creditNote.id, { recipients, extraLine: null }, transport, "2026-12-03");

    const [email] = transport.sentEmails();
    expect(sent.progress).toBe("sent");
    expect(email!.subject).toBe(`Credit note ${creditNote.number} from Gent Studio BV`);
    expect(email!.text).toContain(`credit note ${creditNote.number} for -€242.00, which credits invoice ${number}.`);
    expect(email!.attachments[0]!.filename).toBe(`Credit-note-${creditNote.number}.pdf`);
  });

  it("can send an invoice again, adding another send", async () => {
    const transport = fakeEmailTransport();
    const { actor, invoiceId } = await finalisedInvoice();

    await emailInvoice(database, actor, invoiceId, { recipients, extraLine: null }, transport, "2026-12-02");
    const again = await emailInvoice(database, actor, invoiceId, { recipients, extraLine: "A reminder." }, transport, "2026-12-20");

    expect(again.sends).toHaveLength(2);
    expect(transport.sentEmails()).toHaveLength(2);
  });

  it("writes no send when the email fails, and says why", async () => {
    const transport = fakeEmailTransport();
    const { actor, invoiceId } = await finalisedInvoice();
    transport.failWith(new Error("Connection refused by smtp.example.com:587"));

    const sending = emailInvoice(database, actor, invoiceId, { recipients, extraLine: null }, transport, "2026-12-02");

    await expect(sending).rejects.toThrow(InvoiceEmailNotSent);
    await expect(sending).rejects.toThrow("The email could not be sent: Connection refused by smtp.example.com:587");
    expect(await getInvoice(database, actor, invoiceId, "2026-12-02")).toMatchObject({ progress: "finalised", sends: [] });
    expect((await listAuditRecords(database, actor, invoiceId)).filter(({ action }) => action === "invoice.emailed")).toEqual([]);
  });

  it("refuses without any recipient, or with one that is not an email address", async () => {
    const transport = fakeEmailTransport();
    const { actor, invoiceId } = await finalisedInvoice();

    await expect(emailInvoice(database, actor, invoiceId, { recipients: [" "], extraLine: null }, transport)).rejects.toThrow(InvalidInput);
    await expect(emailInvoice(database, actor, invoiceId, { recipients: ["not an address"], extraLine: null }, transport)).rejects.toMatchObject({
      fields: { recipients: expect.any(String) },
    });
    expect(transport.sentEmails()).toEqual([]);
  });

  it("refuses an extra line that spans more than one line", async () => {
    const transport = fakeEmailTransport();
    const { actor, invoiceId } = await finalisedInvoice();

    await expect(
      emailInvoice(database, actor, invoiceId, { recipients, extraLine: "One\nTwo" }, transport),
    ).rejects.toMatchObject({ fields: { extraLine: expect.any(String) } });
  });

  it("refuses a draft", async () => {
    const transport = fakeEmailTransport();
    const { actor, draftId } = await draftInvoice();

    await expect(emailInvoice(database, actor, draftId, { recipients, extraLine: null }, transport)).rejects.toThrow(DraftNotEmailable);
    expect(transport.sentEmails()).toEqual([]);
  });

  it("refuses an invoice of another workspace", async () => {
    const transport = fakeEmailTransport();
    const { invoiceId } = await finalisedInvoice();
    const { actor: other } = await finalisedInvoice();

    await expect(emailInvoice(database, other, invoiceId, { recipients, extraLine: null }, transport)).rejects.toThrow(InvoiceNotFound);
  });

  it("refuses when no email transport is configured", async () => {
    const { actor, invoiceId } = await finalisedInvoice();

    await expect(emailInvoice(database, actor, invoiceId, { recipients, extraLine: null }, null)).rejects.toThrow(EmailNotConfigured);
  });

  it("writes an audit record in the same transaction", async () => {
    const transport = fakeEmailTransport();
    const { actor, invoiceId } = await finalisedInvoice();

    const { sends } = await emailInvoice(database, actor, invoiceId, { recipients, extraLine: "Thanks." }, transport, "2026-12-02");

    const records = (await listAuditRecords(database, actor, invoiceId)).filter(({ action }) => action === "invoice.emailed");
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      before: { sends: 0 },
      after: { sendId: sends[0]!.id, method: "email", recipients, subject: transport.sentEmails()[0]!.subject, extraLine: "Thanks." },
    });
  });
});

describe("emailInvoice in each invoice language", () => {
  const wordings = {
    en: { invoice: "Invoice", creditNote: "Credit note", from: "from", text: "Please find attached invoice" },
    nl: { invoice: "Factuur", creditNote: "Creditnota", from: "van", text: "In de bijlage vindt u factuur" },
    de: { invoice: "Rechnung", creditNote: "Rechnungskorrektur", from: "von", text: "anbei erhalten Sie die Rechnung" },
    fr: { invoice: "Facture", creditNote: "Avoir", from: "de", text: "Veuillez trouver ci-joint la facture" },
  } as const;

  for (const [language, wording] of Object.entries(wordings) as [Language, (typeof wordings)[Language]][]) {
    it(`emails an invoice and its credit note in ${language} with the sender, reply address, subject and the stored documents`, async () => {
      const transport = fakeEmailTransport({ sendingAddress: "invoices@huygen.example" });
      const { actor, invoiceId, number } = await finalisedInvoice({ language, attachEInvoice: true });
      const creditNote = await creditInvoice(database, actor, invoiceId, renderedAs, "2026-12-03");

      await emailInvoice(database, actor, invoiceId, { recipients, extraLine: "Extra." }, transport, "2026-12-02");
      await emailInvoice(database, actor, creditNote.id, { recipients, extraLine: null }, transport, "2026-12-03");

      const [invoiceEmail, creditNoteEmail] = transport.sentEmails();
      for (const email of [invoiceEmail!, creditNoteEmail!]) {
        expect(email).toMatchObject({
          from: { name: "Gent Studio BV", address: "invoices@huygen.example" },
          replyTo: "billing@gentstudio.example",
          to: recipients,
        });
      }
      expect(invoiceEmail!.subject).toBe(`${wording.invoice} ${number} ${wording.from} Gent Studio BV`);
      expect(invoiceEmail!.text).toContain(`${wording.text} ${number}`);
      expect(invoiceEmail!.text).toContain("\n\nExtra.\n\n");
      expect(creditNoteEmail!.subject).toBe(`${wording.creditNote} ${creditNote.number} ${wording.from} Gent Studio BV`);
      expect(creditNoteEmail!.text).toContain(number);
      for (const [email, id, name] of [
        [invoiceEmail!, invoiceId, `${wording.invoice}-${number}`],
        [creditNoteEmail!, creditNote.id, `${wording.creditNote.replaceAll(" ", "-")}-${creditNote.number}`],
      ] as const) {
        const pdf = (await getInvoicePdf(database, actor, id, renderedAs, "2026-12-03")).content;
        const xml = (await getInvoiceXml(database, actor, id)).content;
        expect(email.attachments).toEqual([
          { filename: `${name}.pdf`, contentType: "application/pdf", content: pdf },
          { filename: `${name}.xml`, contentType: "application/xml", content: xml },
        ]);
      }
    });
  }
});

describe("getInvoiceEmail", () => {
  it("shows the client's invoice email addresses, the sender, the subject, the text and the attachments", async () => {
    const transport = fakeEmailTransport({ sendingAddress: "invoices@huygen.example" });
    const { actor, invoiceId, number } = await finalisedInvoice({ attachEInvoice: true });

    expect(await getInvoiceEmail(database, actor, invoiceId, transport)).toEqual({
      recipients: antwerp.invoiceEmailAddresses,
      from: { name: "Gent Studio BV", address: "invoices@huygen.example" },
      replyTo: "billing@gentstudio.example",
      subject: `Factuur ${number} van Gent Studio BV`,
      text: expect.stringContaining(`factuur ${number} van € 242,00`),
      attachments: [`Factuur-${number}.pdf`, `Factuur-${number}.xml`],
    });
  });

  it("shows no recipients for a client without invoice email addresses", async () => {
    const transport = fakeEmailTransport();
    const { actor, clientId, invoiceId } = await finalisedInvoice();
    await changeClient(database, actor, clientId, { ...antwerp, invoiceEmailAddresses: [] });

    expect((await getInvoiceEmail(database, actor, invoiceId, transport)).recipients).toEqual([]);
  });

  it("refuses a draft, and refuses when no email transport is configured", async () => {
    const { actor, draftId } = await draftInvoice();
    const { actor: other, invoiceId } = await finalisedInvoice();

    await expect(getInvoiceEmail(database, actor, draftId, fakeEmailTransport())).rejects.toThrow(DraftNotEmailable);
    await expect(getInvoiceEmail(database, other, invoiceId, null)).rejects.toThrow(EmailNotConfigured);
  });
});
