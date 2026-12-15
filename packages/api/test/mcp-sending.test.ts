import { createDatabase } from "@huygen/domain";
import { afterAll, describe, expect, inject, it } from "vitest";
import { email, get, peppol, post, send, signUp } from "./api";
import { connect } from "./mcp-client";

const database = createDatabase(inject("databaseUrl"));

afterAll(() => database.$client.end());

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

function enterpriseNumber() {
  return `0${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
}

interface ClientDetails {
  invoiceEmailAddresses?: string[];
  attachEInvoice?: boolean;
  vatNumber?: string | null;
}

async function workspace() {
  const { cookie, session } = await signUp();
  expect((await send("PUT", "/v1/workspace/settings", ghent, cookie)).status).toBe(200);
  return { cookie, workspaceId: session.workspaceId };
}

const antwerp = { name: "Antwerpen NV", street: "Meir 1", postalCode: "2000", city: "Antwerpen", country: "BE" };

async function finalisedInvoiceFor(cookie: string, { invoiceEmailAddresses = [], attachEInvoice = false, vatNumber = null }: ClientDetails = {}) {
  const client = { ...antwerp, vatNumber, invoiceEmailAddresses, attachEInvoice };
  const { id: clientId } = (await (await post("/v1/clients", client, cookie)).json()) as { id: string };
  const project = (await (
    await post("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie)
  ).json()) as { id: string };
  await post("/v1/time-entries", { projectId: project.id, date: "2026-11-03", duration: "2:00" }, cookie);
  const { id } = (await (
    await post("/v1/invoices?today=2026-12-01", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)
  ).json()) as { id: string };
  const finalised = (await (await post(`/v1/invoices/${id}/finalise?today=2026-12-01`, {}, cookie)).json()) as { number: string };
  return { id, clientId, number: finalised.number };
}

function uniqueAddress() {
  return `${crypto.randomUUID()}@antwerpen.example`;
}

const sentTo = (address: string) => email.sentEmails().filter(({ to }) => to.includes(address));

async function shownInvoice(cookie: string, id: string) {
  return (await (await get(`/v1/invoices/${id}`, { cookie })).json()) as { progress: string; sends: unknown[] };
}

describe("send_invoice by email without a confirmation code", () => {
  it("sends nothing and previews the email to the client's invoice addresses with a code", async () => {
    const { cookie } = await workspace();
    const address = uniqueAddress();
    const { id, clientId, number } = await finalisedInvoiceFor(cookie, { invoiceEmailAddresses: [address], attachEInvoice: true });
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "send_invoice", arguments: { invoiceId: id, via: "email", extraLine: "Thank you!" } });

    expect(result.isError).toBeFalsy();
    expect(sentTo(address)).toEqual([]);
    expect(await shownInvoice(cookie, id)).toMatchObject({ progress: "finalised", sends: [] });
    const { confirmation, ...preview } = result.structuredContent as { confirmation: { code: string; expiresAt: string } };
    expect(confirmation.code).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(preview).toEqual({
      sent: false,
      via: "email",
      invoice: { id, kind: "invoice", number, client: { id: clientId, name: "Antwerpen NV" }, total: { amount: 24200, currency: "EUR" } },
      email: {
        recipients: [address],
        from: { name: "Gent Studio BV", address: "invoices@huygen.example" },
        replyTo: "billing@gentstudio.example",
        subject: `Invoice ${number} from Gent Studio BV`,
        text: `Hello,\n\nPlease find attached invoice ${number} for €242.00, due on 31 December 2026.\n\nThank you!\n\nKind regards,\nGent Studio BV`,
        attachments: [`Invoice-${number}.pdf`, `Invoice-${number}.xml`],
      },
    });
    expect(result.content).toEqual([
      {
        type: "text",
        text: `Sending cannot be undone. This would email invoice ${number} for Antwerpen NV, total €242.00, to ${address}, from Gent Studio BV <invoices@huygen.example> with replies to billing@gentstudio.example, subject "Invoice ${number} from Gent Studio BV", with Invoice-${number}.pdf and Invoice-${number}.xml attached. Nothing has been sent yet. To send it, show the user this and call send_invoice again with the same via, recipients and extra line and the confirmation code ${confirmation.code} within 10 minutes.`,
      },
    ]);
  });
});

type Client = Awaited<ReturnType<typeof connect>>["client"];

interface SendArguments {
  invoiceId: string;
  via: "email" | "peppol";
  recipients?: string[];
  extraLine?: string;
}

async function codeFor(client: Client, args: SendArguments) {
  const preview = await client.callTool({ name: "send_invoice", arguments: { ...args } });
  expect(preview.isError).toBeFalsy();
  return (preview.structuredContent as { confirmation: { code: string } }).confirmation.code;
}

function sendWith(client: Client, args: SendArguments, confirmationCode: string) {
  return client.callTool({ name: "send_invoice", arguments: { ...args, confirmationCode } });
}

function refusal(text: string) {
  return { isError: true, content: [{ type: "text", text }] };
}

function inWorkspaceOf<T>(workspaceId: string, work: (sql: typeof database.$client) => Promise<T>) {
  return database.$client.begin(async (sql) => {
    await sql`select set_config('huygen.workspace_id', ${workspaceId}, true)`;
    return work(sql as unknown as typeof database.$client);
  });
}

function auditOf(workspaceId: string, subjectId: string, action: string) {
  return inWorkspaceOf(
    workspaceId,
    (sql) => sql<{ actorApp: string | null; after: unknown }[]>`
      select actor_app as "actorApp", after from audit_records
      where workspace_id = ${workspaceId} and subject_id = ${subjectId} and action = ${action} order by occurred_at`,
  );
}

const changed = "What this confirmation code previewed has changed since, so it no longer confirms anything. Call the tool again without a code for a new preview and code.";

describe("send_invoice by email with a confirmation code", () => {
  it("emails the stored PDF and XML, adds the send and writes the audit record with the app", async () => {
    const { cookie, workspaceId } = await workspace();
    const address = uniqueAddress();
    const { id, number } = await finalisedInvoiceFor(cookie, { invoiceEmailAddresses: [address], attachEInvoice: true });
    const { client } = await connect(cookie);
    const args = { invoiceId: id, via: "email" as const, extraLine: "Thank you!" };
    const code = await codeFor(client, args);

    const result = await sendWith(client, args, code);

    expect(result.isError).toBeFalsy();
    const [sent] = sentTo(address);
    const pdf = new Uint8Array(await (await get(`/v1/invoices/${id}/pdf`, { cookie })).arrayBuffer());
    const xml = new Uint8Array(await (await get(`/v1/invoices/${id}/xml`, { cookie })).arrayBuffer());
    expect(sent!.attachments.map(({ filename }) => filename)).toEqual([`Invoice-${number}.pdf`, `Invoice-${number}.xml`]);
    expect(Buffer.from(sent!.attachments[0]!.content).equals(Buffer.from(pdf))).toBe(true);
    expect(Buffer.from(sent!.attachments[1]!.content).equals(Buffer.from(xml))).toBe(true);
    expect(sent!.text).toContain("\n\nThank you!\n\nKind regards,");
    const shown = await shownInvoice(cookie, id);
    expect(shown).toMatchObject({ progress: "sent", sends: [{ method: "email", recipients: [address] }] });
    expect(result.structuredContent).toMatchObject({
      sent: true,
      via: "email",
      email: { recipients: [address] },
      send: shown.sends[0],
    });
    expect(result.content).toEqual([{ type: "text", text: `Emailed invoice ${number} for Antwerpen NV, total €242.00, to ${address}.` }]);
    expect(await auditOf(workspaceId, id, "invoice.emailed")).toEqual([
      { actorApp: "Test Agent", after: expect.objectContaining({ recipients: [address], extraLine: "Thank you!" }) },
    ]);
  });

  it("sends only the PDF when the client has the e-invoice turned off, to the recipients given for this send", async () => {
    const { cookie } = await workspace();
    const { id, number } = await finalisedInvoiceFor(cookie, { invoiceEmailAddresses: [uniqueAddress()] });
    const { client } = await connect(cookie);
    const once = uniqueAddress();
    const args = { invoiceId: id, via: "email" as const, recipients: [once] };

    const result = await sendWith(client, args, await codeFor(client, args));

    expect(result.isError).toBeFalsy();
    expect(sentTo(once).map(({ attachments }) => attachments.map(({ filename }) => filename))).toEqual([[`Invoice-${number}.pdf`]]);
  });
});

describe("send_invoice by email with a code for another email", () => {
  it("refuses the code and sends nothing when the recipients differ from the preview", async () => {
    const { cookie } = await workspace();
    const { id } = await finalisedInvoiceFor(cookie, { invoiceEmailAddresses: [uniqueAddress()] });
    const { client } = await connect(cookie);
    const other = uniqueAddress();
    const code = await codeFor(client, { invoiceId: id, via: "email" });

    const result = await sendWith(client, { invoiceId: id, via: "email", recipients: [other] }, code);

    expect(result).toMatchObject(refusal(changed));
    expect(sentTo(other)).toEqual([]);
    expect(await shownInvoice(cookie, id)).toMatchObject({ sends: [] });
  });

  it("refuses the code when the extra line differs from the preview", async () => {
    const { cookie } = await workspace();
    const address = uniqueAddress();
    const { id } = await finalisedInvoiceFor(cookie, { invoiceEmailAddresses: [address] });
    const { client } = await connect(cookie);
    const code = await codeFor(client, { invoiceId: id, via: "email", extraLine: "Thank you!" });

    const result = await sendWith(client, { invoiceId: id, via: "email", extraLine: "Pay now!" }, code);

    expect(result).toMatchObject(refusal(changed));
    expect(sentTo(address)).toEqual([]);
  });

  it("refuses the code when the client's invoice addresses changed after the preview", async () => {
    const { cookie } = await workspace();
    const before = uniqueAddress();
    const after = uniqueAddress();
    const { id, clientId } = await finalisedInvoiceFor(cookie, { invoiceEmailAddresses: [before] });
    const { client } = await connect(cookie);
    const code = await codeFor(client, { invoiceId: id, via: "email" });
    expect((await send("PUT", `/v1/clients/${clientId}`, { ...antwerp, invoiceEmailAddresses: [after] }, cookie)).status).toBe(200);

    const result = await sendWith(client, { invoiceId: id, via: "email" }, code);

    expect(result).toMatchObject(refusal(changed));
    expect([...sentTo(before), ...sentTo(after)]).toEqual([]);
  });
});

describe("send_invoice by email that the mail server does not take", () => {
  it("returns the error and adds no send", async () => {
    const { cookie, workspaceId } = await workspace();
    const { id } = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);
    const args = { invoiceId: id, via: "email" as const, recipients: ["refused@example.com"] };

    const result = await sendWith(client, args, await codeFor(client, args));

    expect(result).toMatchObject(refusal("The email could not be sent: 550 Mailbox unavailable: refused@example.com"));
    expect(await shownInvoice(cookie, id)).toMatchObject({ progress: "finalised", sends: [] });
    expect(await auditOf(workspaceId, id, "invoice.emailed")).toEqual([]);
  });
});

async function peppolWorkspace() {
  const created = await workspace();
  const connected = (await (await post("/v1/workspace/peppol-connection", {}, created.cookie)).json()) as { verificationUrl: string };
  peppol.verify(connected.verificationUrl.split("/").at(-1)!);
  expect(await (await get("/v1/workspace/peppol-connection", { cookie: created.cookie })).json()).toMatchObject({ status: "verified" });
  return created;
}

async function invoiceForPeppol(cookie: string, { onPeppol }: { onPeppol: boolean }) {
  const number = enterpriseNumber();
  if (onPeppol) peppol.addParticipant({ scheme: "0208", value: number });
  return { ...(await finalisedInvoiceFor(cookie, { vatNumber: `BE${number}` })), enterpriseNumber: number };
}

async function peppolSending(cookie: string, id: string) {
  return (await (await get(`/v1/invoices/${id}/peppol-sending`, { cookie })).json()) as { status: string | null; history: unknown[] };
}

describe("send_invoice over Peppol without a confirmation code", () => {
  it("sends nothing and previews the client's Peppol identifier and that it can receive", async () => {
    const { cookie } = await peppolWorkspace();
    const { id, clientId, number, enterpriseNumber } = await invoiceForPeppol(cookie, { onPeppol: true });
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "send_invoice", arguments: { invoiceId: id, via: "peppol" } });

    expect(result.isError).toBeFalsy();
    expect(await peppolSending(cookie, id)).toMatchObject({ status: null, history: [] });
    const { confirmation, ...preview } = result.structuredContent as { confirmation: { code: string } };
    expect(preview).toEqual({
      sent: false,
      via: "peppol",
      invoice: { id, kind: "invoice", number, client: { id: clientId, name: "Antwerpen NV" }, total: { amount: 24200, currency: "EUR" } },
      peppol: { recipient: { scheme: "0208", value: enterpriseNumber }, reachable: "can_receive" },
    });
    expect(result.content).toEqual([
      {
        type: "text",
        text: `Sending cannot be undone. This would send invoice ${number} for Antwerpen NV, total €242.00, over Peppol to 0208:${enterpriseNumber}, which can receive on Peppol. Nothing has been sent yet. To send it, show the user this and call send_invoice again with via peppol and the confirmation code ${confirmation.code} within 10 minutes.`,
      },
    ]);
  });

  it("says when the client cannot receive on Peppol", async () => {
    const { cookie } = await peppolWorkspace();
    const { id, enterpriseNumber } = await invoiceForPeppol(cookie, { onPeppol: false });
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "send_invoice", arguments: { invoiceId: id, via: "peppol" } });

    expect(result.structuredContent).toMatchObject({ peppol: { reachable: "not_on_peppol" } });
    expect(result.content).toEqual([
      expect.objectContaining({
        text: expect.stringContaining(
          `over Peppol to 0208:${enterpriseNumber}, which cannot receive on Peppol: confirming records that nothing was sent, and the user should send the PDF to the client another way.`,
        ),
      }),
    ]);
  });
});

describe("send_invoice over Peppol with a confirmation code", () => {
  it("hands the stored XML to the provider as the app does and writes the audit record with the app", async () => {
    const { cookie, workspaceId } = await peppolWorkspace();
    const { id, number, enterpriseNumber } = await invoiceForPeppol(cookie, { onPeppol: true });
    const { client } = await connect(cookie);
    const args = { invoiceId: id, via: "peppol" as const };

    const result = await sendWith(client, args, await codeFor(client, args));

    expect(result.isError).toBeFalsy();
    const sending = await peppolSending(cookie, id);
    expect(sending).toMatchObject({ status: "sending", history: [{ status: "sending", recipient: { scheme: "0208", value: enterpriseNumber } }] });
    const documentId = (sending.history[0] as { documentId: string }).documentId;
    const xml = new Uint8Array(await (await get(`/v1/invoices/${id}/xml`, { cookie })).arrayBuffer());
    const sent = peppol.sentDocuments().find((document) => document.documentId === documentId)!;
    expect(Buffer.from(sent.xml).equals(Buffer.from(xml))).toBe(true);
    expect(result.structuredContent).toMatchObject({
      sent: true,
      via: "peppol",
      peppol: { recipient: { scheme: "0208", value: enterpriseNumber }, reachable: "can_receive" },
      sending: { status: "sending", canSend: false, reason: null },
    });
    expect(result.content).toEqual([
      {
        type: "text",
        text: `Handed invoice ${number} for Antwerpen NV, total €242.00, to the Peppol provider for 0208:${enterpriseNumber}; it is on its way. get_invoice shows when it is delivered.`,
      },
    ]);
    expect(await auditOf(workspaceId, id, "invoice.peppol_send_attempted")).toEqual([
      { actorApp: "Test Agent", after: expect.objectContaining({ status: "sending" }) },
    ]);
  });

  it("records that the client is not on Peppol and says to send the PDF, as the app does", async () => {
    const { cookie } = await peppolWorkspace();
    const { id } = await invoiceForPeppol(cookie, { onPeppol: false });
    const { client } = await connect(cookie);
    const args = { invoiceId: id, via: "peppol" as const };

    const result = await sendWith(client, args, await codeFor(client, args));

    expect(result.isError).toBeFalsy();
    expect(await peppolSending(cookie, id)).toMatchObject({ status: "not_on_peppol" });
    expect(result.structuredContent).toMatchObject({ sent: false, peppol: { reachable: "not_on_peppol" }, sending: { status: "not_on_peppol", canSend: true } });
    expect(result.content).toEqual([
      expect.objectContaining({
        text: expect.stringMatching(/The client cannot receive invoices over Peppol\. Send the PDF to the client yourself\.$/),
      }),
    ]);
  });

  it("refuses a code from an email preview", async () => {
    const { cookie } = await peppolWorkspace();
    const { id } = await invoiceForPeppol(cookie, { onPeppol: true });
    const { client } = await connect(cookie);
    const code = await codeFor(client, { invoiceId: id, via: "email", recipients: [uniqueAddress()] });

    const result = await sendWith(client, { invoiceId: id, via: "peppol" }, code);

    expect(result).toMatchObject(refusal(changed));
    expect(await peppolSending(cookie, id)).toMatchObject({ status: null });
  });

  it("refuses with the app's message when the client has no Peppol identifier", async () => {
    const { cookie } = await peppolWorkspace();
    const { id } = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "send_invoice", arguments: { invoiceId: id, via: "peppol" } });

    expect(result).toMatchObject(
      refusal("The client has no Peppol identifier. Add its VAT or enterprise number, or fix its Peppol identifier, then send."),
    );
  });
});

describe("send_invoice", () => {
  it("carries the destructive hint, so the client asks the user as well", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const { tools } = await client.listTools();

    expect(tools.find(({ name }) => name === "send_invoice")?.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
  });

  it("is refused for an app with read only access", async () => {
    const { cookie } = await workspace();
    const { id } = await finalisedInvoiceFor(cookie, { invoiceEmailAddresses: [uniqueAddress()] });
    const { client } = await connect(cookie, "read_only");

    const result = await client.callTool({ name: "send_invoice", arguments: { invoiceId: id, via: "email" } });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: expect.stringMatching(/^send_invoice is refused: this app has read only access/) }] });
  });

  it("refuses a draft with the app's message", async () => {
    const { cookie } = await workspace();
    const { id: clientId } = (await (await post("/v1/clients", { ...antwerp, invoiceEmailAddresses: [uniqueAddress()] }, cookie)).json()) as { id: string };
    const { id } = (await (await post("/v1/invoices?today=2026-12-01", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)).json()) as { id: string };
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "send_invoice", arguments: { invoiceId: id, via: "email" } });

    expect(result.isError).toBe(true);
    expect(email.sentEmails().filter(({ subject }) => subject.includes(id))).toEqual([]);
  });
});

describe("send_invoice for a credit note", () => {
  it("emails the credit note with its own subject and text", async () => {
    const { cookie } = await workspace();
    const address = uniqueAddress();
    const { id: invoiceId, number: creditedNumber } = await finalisedInvoiceFor(cookie, { invoiceEmailAddresses: [address] });
    const creditNote = (await (await post(`/v1/invoices/${invoiceId}/credit?today=2026-12-03`, {}, cookie)).json()) as { id: string; number: string };
    const { client } = await connect(cookie);
    const args = { invoiceId: creditNote.id, via: "email" as const };
    const code = await codeFor(client, args);

    const result = await sendWith(client, args, code);

    expect(result.structuredContent).toMatchObject({
      sent: true,
      invoice: { kind: "credit_note", number: creditNote.number, total: { amount: -24200, currency: "EUR" } },
      email: { subject: `Credit note ${creditNote.number} from Gent Studio BV` },
    });
    expect(sentTo(address).map(({ text }) => text)).toEqual([expect.stringContaining(`which credits invoice ${creditedNumber}.`)]);
    expect(result.content).toEqual([
      { type: "text", text: `Emailed credit note ${creditNote.number} for Antwerpen NV, total -€242.00, to ${address}.` },
    ]);
  });
});

describe("send_invoice with a code that was used", () => {
  it("refuses it and sends nothing more", async () => {
    const { cookie } = await workspace();
    const address = uniqueAddress();
    const { id } = await finalisedInvoiceFor(cookie, { invoiceEmailAddresses: [address] });
    const { client } = await connect(cookie);
    const args = { invoiceId: id, via: "email" as const };
    const code = await codeFor(client, args);
    await sendWith(client, args, code);

    const result = await sendWith(client, args, code);

    expect(result).toMatchObject(refusal("This confirmation code has already been used. Call the tool again without a code for a new preview and code."));
    expect(sentTo(address)).toHaveLength(1);
  });
});

describe("send_invoice over Peppol when Peppol cannot be reached", () => {
  it("still previews, saying the lookup could not be done", async () => {
    const { cookie } = await peppolWorkspace();
    const { id } = await invoiceForPeppol(cookie, { onPeppol: true });
    const { client } = await connect(cookie);
    peppol.failWith(new Error("Service unavailable"));
    try {
      const result = await client.callTool({ name: "send_invoice", arguments: { invoiceId: id, via: "peppol" } });

      expect(result.structuredContent).toMatchObject({ sent: false, peppol: { reachable: "unavailable" } });
      expect(result.content).toEqual([
        expect.objectContaining({ text: expect.stringContaining("whose Peppol status could not be looked up now") }),
      ]);
    } finally {
      peppol.failWith(null);
    }
  });
});
