import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity, type Actor } from "../identity/identity";
import { connectToPeppol, getPeppolConnection } from "../identity/peppol-connection";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { addDays, todayInUtc } from "../calendar-date";
import { createDraftInvoice } from "./create-draft-invoice";
import { emailConfirmedInvoice, emailInvoice, previewInvoiceEmailSend } from "./email-invoice";
import { fakeEmailTransport } from "./fake-email-transport";
import { fakePeppolTransport } from "./fake-peppol-transport";
import { finaliseInvoice } from "./finalise-invoice";
import { DailyEmailLimitReached } from "./invoice-errors";
import type { RenderInvoicePdf } from "./invoice-document";
import { sendViaPeppol } from "./send-via-peppol";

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
};

const recipients = ["finance@antwerpen.example"];
const today = todayInUtc();
const tomorrow = addDays(today, 1);

async function workspace() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, ghent);
  return actor;
}

async function finalisedInvoiceIn(actor: Actor) {
  const { id: clientId } = await addClient(database, actor, { ...antwerp, name: `Client ${randomUUID()}` });
  const project = await addProject(database, actor, { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-03", duration: "2:00" });
  const draft = await createDraftInvoice(database, actor, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
  return (await finaliseInvoice(database, actor, draft.id, renderedAs, "2026-12-01")).id;
}

function emailing(transport: ReturnType<typeof fakeEmailTransport>, actor: Actor, invoiceId: string, day = today) {
  return emailInvoice(database, actor, invoiceId, { recipients, extraLine: null }, transport, day);
}

describe("the daily limit on invoice emails", () => {
  it("refuses the email over the limit, lets another workspace send, and lets the first send again the next day", async () => {
    const transport = fakeEmailTransport({ dailyLimit: 2 });
    const actor = await workspace();
    const [first, second, third] = [await finalisedInvoiceIn(actor), await finalisedInvoiceIn(actor), await finalisedInvoiceIn(actor)];
    const other = await workspace();
    const otherInvoice = await finalisedInvoiceIn(other);

    await emailing(transport, actor, first!);
    await emailing(transport, actor, second!);
    await expect(emailing(transport, actor, third!)).rejects.toThrow(DailyEmailLimitReached);
    await expect(emailing(transport, actor, third!)).rejects.toThrow(/daily limit.*tomorrow/i);
    expect(transport.sentEmails()).toHaveLength(2);

    await emailing(transport, other, otherInvoice);
    expect(transport.sentEmails()).toHaveLength(3);

    await emailing(transport, actor, third!, tomorrow);
    expect(transport.sentEmails()).toHaveLength(4);
  });

  it("refuses at the confirmed send as well", async () => {
    const transport = fakeEmailTransport({ dailyLimit: 1 });
    const actor = await workspace();
    const [first, second] = [await finalisedInvoiceIn(actor), await finalisedInvoiceIn(actor)];
    await emailing(transport, actor, first!);

    const { confirmation } = await previewInvoiceEmailSend(database, actor, second!, { recipients }, transport);
    await expect(emailConfirmedInvoice(database, actor, second!, { recipients }, confirmation.code, transport)).rejects.toThrow(DailyEmailLimitReached);
    expect(transport.sentEmails()).toHaveLength(1);
  });

  it("applies no limit when none is set", async () => {
    const transport = fakeEmailTransport();
    const actor = await workspace();
    for (let sent = 0; sent < 3; sent++) await emailing(transport, actor, await finalisedInvoiceIn(actor));
    expect(transport.sentEmails()).toHaveLength(3);
  });

  it("neither counts nor refuses sending over Peppol", async () => {
    const transport = fakeEmailTransport({ dailyLimit: 1 });
    const peppol = fakePeppolTransport({ participants: [{ scheme: "0208", value: "0987654321" }] });
    const actor = await workspace();
    await connectToPeppol(database, actor, peppol);
    peppol.verify(peppol.registeredSenders().at(-1)!.companyId);
    await getPeppolConnection(database, actor, peppol);
    const [first, second] = [await finalisedInvoiceIn(actor), await finalisedInvoiceIn(actor)];

    await sendViaPeppol(database, actor, first!, peppol);
    await sendViaPeppol(database, actor, second!, peppol);
    expect(peppol.sentDocuments()).toHaveLength(2);

    await emailing(transport, actor, first!);
    expect(transport.sentEmails()).toHaveLength(1);
  });
});
