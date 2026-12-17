import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { addDraftInvoiceLine } from "../billing/add-draft-invoice-line";
import { changeDraftInvoice } from "../billing/change-draft-invoice";
import { changeDraftInvoiceLine } from "../billing/change-draft-invoice-line";
import { clearInvoicePayment } from "../billing/clear-invoice-payment";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { creditConfirmedInvoice, creditInvoice, previewInvoiceCredit } from "../billing/credit-invoice";
import { deleteDraftInvoice } from "../billing/delete-draft-invoice";
import { deleteDraftInvoiceLine } from "../billing/delete-draft-invoice-line";
import { emailConfirmedInvoice, emailInvoice, getInvoiceEmail, previewInvoiceEmailSend } from "../billing/email-invoice";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { fakePeppolTransport } from "../billing/fake-peppol-transport";
import { finaliseConfirmedInvoice, finaliseInvoice, previewInvoiceFinalisation } from "../billing/finalise-invoice";
import { getInvoice } from "../billing/get-invoice";
import { getInvoicePdf } from "../billing/get-invoice-pdf";
import { getInvoiceXml } from "../billing/get-invoice-xml";
import { getPeppolSending } from "../billing/get-peppol-sending";
import { lookUpPeppolRecipient } from "../billing/peppol-recipient";
import { changeInvoiceNumbering, getInvoiceNumbering } from "../billing/invoice-numbering";
import { listInvoices } from "../billing/list-invoices";
import { markInvoiceAsPaid } from "../billing/mark-invoice-as-paid";
import { markInvoiceAsSent } from "../billing/mark-invoice-as-sent";
import { reorderDraftInvoiceLines } from "../billing/reorder-draft-invoice-lines";
import { previewPeppolSend, sendConfirmedViaPeppol, sendViaPeppol } from "../billing/send-via-peppol";
import { takeTimeEntryOffDraft } from "../billing/take-time-entry-off-draft";
import { changeImport } from "../tracking/import/change-import";
import { confirmImport } from "../tracking/import/confirm-import";
import { readImportColumns } from "../tracking/import/csv/read-csv-columns";
import { stageCsvImport } from "../tracking/import/csv/stage-csv-import";
import { getImportPreview } from "../tracking/import/get-import-preview";
import { listImports } from "../tracking/import/list-imports";
import { stageHarvestImport } from "../tracking/import/stage-harvest-import";
import { undoImport } from "../tracking/import/undo-import";
import { Forbidden, createIdentity, type Actor } from "./identity";
import { inviteColleague, listTeam, revokeInvitation } from "./invitations";
import { changeInvoiceRounding, getInvoiceRounding } from "./invoice-rounding";
import { connectToPeppol, getPeppolConnection } from "./peppol-connection";
import { getWorkspaceSettings, updateWorkspaceSettings } from "./workspace-settings";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const invoices = "Only the owner and admins work with invoices.";
const settings = "Only the owner and admins work with the workspace settings.";
const imports = "Only the owner and admins import.";
const team = "Only the owner and admins work with the team.";

const id = randomUUID();
const render = () => Promise.resolve(new Uint8Array());
const email = fakeEmailTransport();
const peppol = fakePeppolTransport();
const anything = {} as never;

type Attempt = (member: Actor) => unknown;

const refused: [string, string, Attempt][] = [
  ["listInvoices", invoices, (member) => listInvoices(database, member)],
  ["getInvoice", invoices, (member) => getInvoice(database, member, id)],
  ["createDraftInvoice", invoices, (member) => createDraftInvoice(database, member, anything)],
  ["changeDraftInvoice", invoices, (member) => changeDraftInvoice(database, member, id, anything)],
  ["deleteDraftInvoice", invoices, (member) => deleteDraftInvoice(database, member, id)],
  ["addDraftInvoiceLine", invoices, (member) => addDraftInvoiceLine(database, member, id, anything)],
  ["changeDraftInvoiceLine", invoices, (member) => changeDraftInvoiceLine(database, member, id, id, anything)],
  ["deleteDraftInvoiceLine", invoices, (member) => deleteDraftInvoiceLine(database, member, id, id)],
  ["reorderDraftInvoiceLines", invoices, (member) => reorderDraftInvoiceLines(database, member, id, [])],
  ["takeTimeEntryOffDraft", invoices, (member) => takeTimeEntryOffDraft(database, member, id, id)],
  ["finaliseInvoice", invoices, (member) => finaliseInvoice(database, member, id, render)],
  ["previewInvoiceFinalisation", invoices, (member) => previewInvoiceFinalisation(database, member, id)],
  ["finaliseConfirmedInvoice", invoices, (member) => finaliseConfirmedInvoice(database, member, id, "123456", render)],
  ["creditInvoice", invoices, (member) => creditInvoice(database, member, id, render)],
  ["previewInvoiceCredit", invoices, (member) => previewInvoiceCredit(database, member, id)],
  ["creditConfirmedInvoice", invoices, (member) => creditConfirmedInvoice(database, member, id, "123456", render)],
  ["getInvoiceEmail", invoices, (member) => getInvoiceEmail(database, member, id, email)],
  ["emailInvoice", invoices, (member) => emailInvoice(database, member, id, anything, email)],
  ["previewInvoiceEmailSend", invoices, (member) => previewInvoiceEmailSend(database, member, id, anything, email)],
  ["emailConfirmedInvoice", invoices, (member) => emailConfirmedInvoice(database, member, id, anything, "123456", email)],
  ["markInvoiceAsSent", invoices, (member) => markInvoiceAsSent(database, member, id)],
  ["markInvoiceAsPaid", invoices, (member) => markInvoiceAsPaid(database, member, id, { paidOn: "2026-12-01" })],
  ["clearInvoicePayment", invoices, (member) => clearInvoicePayment(database, member, id)],
  ["getInvoicePdf", invoices, (member) => getInvoicePdf(database, member, id, render)],
  ["getInvoiceXml", invoices, (member) => getInvoiceXml(database, member, id)],
  ["getPeppolSending", invoices, (member) => getPeppolSending(database, member, id, peppol)],
  ["lookUpPeppolRecipient", invoices, (member) => lookUpPeppolRecipient(database, member, id, peppol)],
  ["sendViaPeppol", invoices, (member) => sendViaPeppol(database, member, id, peppol)],
  ["previewPeppolSend", invoices, (member) => previewPeppolSend(database, member, id, peppol)],
  ["sendConfirmedViaPeppol", invoices, (member) => sendConfirmedViaPeppol(database, member, id, "123456", peppol)],
  ["getWorkspaceSettings", settings, (member) => getWorkspaceSettings(database, member)],
  ["updateWorkspaceSettings", settings, (member) => updateWorkspaceSettings(database, member, anything)],
  ["getInvoiceRounding", settings, (member) => getInvoiceRounding(database, member)],
  ["changeInvoiceRounding", settings, (member) => changeInvoiceRounding(database, member, anything)],
  ["getInvoiceNumbering", settings, (member) => getInvoiceNumbering(database, member)],
  ["changeInvoiceNumbering", settings, (member) => changeInvoiceNumbering(database, member, anything)],
  ["getPeppolConnection", settings, (member) => getPeppolConnection(database, member, peppol)],
  ["connectToPeppol", settings, (member) => connectToPeppol(database, member, peppol)],
  ["listImports", imports, (member) => listImports(database, member)],
  ["stageHarvestImport", imports, (member) => stageHarvestImport(database, member, { token: "t", accountId: "1" }, anything)],
  ["readImportColumns", imports, (member) => readImportColumns(member, "Date,Project,Hours\n")],
  ["stageCsvImport", imports, (member) => stageCsvImport(database, member, anything)],
  ["getImportPreview", imports, (member) => getImportPreview(database, member, id)],
  ["changeImport", imports, (member) => changeImport(database, member, id, {})],
  ["confirmImport", imports, (member) => confirmImport(database, member, id)],
  ["undoImport", imports, (member) => undoImport(database, member, id)],
  ["listTeam", team, (member) => listTeam(database, member)],
  [
    "inviteColleague",
    team,
    (member) => inviteColleague(database, member, { email: "colleague@example.com", role: "member" }, { transport: email, appUrl: "https://huygen.test" }),
  ],
  ["revokeInvitation", team, (member) => revokeInvitation(database, member, id)],
];

describe("what only the owner and admins may do", () => {
  it.each(refused)("refuses a member on %s with its own message", async (_name, message, attempt) => {
    const { actor: owner } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
    const member: Actor = { ...owner, role: "member" };

    const refusal = (async () => attempt(member))();

    await expect(refusal).rejects.toThrow(Forbidden);
    await expect(refusal).rejects.toThrow(message);
  });
});
