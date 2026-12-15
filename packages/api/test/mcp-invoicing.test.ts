import { createDatabase } from "@huygen/domain";
import { afterAll, describe, expect, inject, it } from "vitest";
import { api, ecb, post, send, signUp } from "./api";
import { connect } from "./mcp-client";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

const database = createDatabase(inject("databaseUrl"));

afterAll(() => database.$client.end());

async function clientWithTime(cookie: string) {
  const client = (await (await post("/v1/clients", acme, cookie)).json()) as { id: string };
  const project = (await (
    await post("/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie)
  ).json()) as { id: string };
  await post("/v1/time-entries", { projectId: project.id, date: "2026-11-02", duration: "1:30", note: "Kick-off" }, cookie);
  return { clientId: client.id, projectId: project.id };
}

async function draftFor(cookie: string) {
  const { clientId, projectId } = await clientWithTime(cookie);
  const response = await post("/v1/invoices", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie);
  const { id } = (await response.json()) as { id: string };
  return { id, clientId, projectId };
}

async function finalisedInvoiceFor(cookie: string) {
  const draft = await draftFor(cookie);
  expect((await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie)).status).toBe(200);
  return draft;
}

async function invoiceShown(cookie: string, id: string, today = "2026-12-10") {
  return (await api.request(`/v1/invoices/${id}?today=${today}`, { headers: { cookie } })).json();
}

async function invoices(cookie: string) {
  const { invoices } = (await (await api.request("/v1/invoices", { headers: { cookie } })).json()) as {
    invoices: { id: string; status: string; number: string | null }[];
  };
  return invoices;
}

function inWorkspaceOf<T>(workspaceId: string, work: (sql: typeof database.$client) => Promise<T>) {
  return database.$client.begin(async (sql) => {
    await sql`select set_config('huygen.workspace_id', ${workspaceId}, true)`;
    return work(sql as unknown as typeof database.$client);
  });
}

function auditOf(workspaceId: string, subjectId: string) {
  return inWorkspaceOf(
    workspaceId,
    (sql) => sql<{ action: string; actorApp: string | null }[]>`
      select action, actor_app as "actorApp" from audit_records
      where workspace_id = ${workspaceId} and subject_id = ${subjectId} order by occurred_at`,
  );
}

function refusal(text: string) {
  return { isError: true, content: [{ type: "text", text }] };
}

describe("create_invoice_draft", () => {
  it("makes a draft of the client's uninvoiced time in the period, as the app does, with its audit record naming the app", async () => {
    const { cookie, session } = await signUp();
    const { clientId } = await clientWithTime(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({
      name: "create_invoice_draft",
      arguments: { clientId, from: "2026-11-01", to: "2026-11-30", today: "2026-12-10" },
    });

    expect(result.isError).toBeFalsy();
    const [draft] = await invoices(cookie);
    expect(draft).toMatchObject({ status: "draft", number: null });
    expect(result.structuredContent).toEqual(await invoiceShown(cookie, draft!.id));
    expect(result.content).toEqual([
      {
        type: "text",
        text: [
          "Draft invoice for Acme, 1 Nov 2026 to 30 Nov 2026: draft.",
          "Invoice date 10 Dec 2026, due 9 Jan 2027.",
          "1 line, subtotal €150.00, VAT €31.50, total €181.50.",
        ].join("\n"),
      },
    ]);
    expect(await auditOf(session.workspaceId, draft!.id)).toEqual([{ action: "invoice.draft_created", actorApp: "Test Agent" }]);
  });

  it("returns the app's message when there is no time to invoice", async () => {
    const { cookie } = await signUp();
    const { clientId } = await clientWithTime(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "create_invoice_draft", arguments: { clientId, from: "2026-10-01", to: "2026-10-31" } });

    expect(result).toMatchObject(refusal("There is no uninvoiced time for this client in this period."));
    expect(await invoices(cookie)).toEqual([]);
  });
});

describe("mark_invoice_paid", () => {
  it("marks a finalised invoice as paid on the date, as the app does, with its audit record naming the app", async () => {
    const { cookie, session } = await signUp();
    const { id } = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "mark_invoice_paid", arguments: { invoiceId: id, paidOn: "2026-12-12", today: "2026-12-14" } });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(await invoiceShown(cookie, id, "2026-12-14"));
    expect(result.structuredContent).toMatchObject({ progress: "paid", paidOn: "2026-12-12" });
    expect(result.content).toEqual([expect.objectContaining({ text: expect.stringMatching(/^Invoice 2026-0001 for Acme, 1 Nov 2026 to 30 Nov 2026: paid on 12 Dec 2026\.\n/) })]);
    expect((await auditOf(session.workspaceId, id)).at(-1)).toEqual({ action: "invoice.marked_as_paid", actorApp: "Test Agent" });
  });

  it("refuses a draft with the app's message", async () => {
    const { cookie } = await signUp();
    const { id } = await draftFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "mark_invoice_paid", arguments: { invoiceId: id, paidOn: "2026-12-12" } });

    expect(result).toMatchObject(refusal("Only a finalised invoice can be paid; a draft or a credit note cannot."));
  });

  it("refuses a credit note with the app's message", async () => {
    const { cookie } = await signUp();
    const { id } = await finalisedInvoiceFor(cookie);
    const creditNote = (await (await send("POST", `/v1/invoices/${id}/credit?today=2026-12-11`, undefined, cookie)).json()) as { id: string };
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "mark_invoice_paid", arguments: { invoiceId: creditNote.id, paidOn: "2026-12-12" } });

    expect(result).toMatchObject(refusal("Only a finalised invoice can be paid; a draft or a credit note cannot."));
  });
});

type Client = Awaited<ReturnType<typeof connect>>["client"];

const askAgain = "Call the tool again without a code for a new preview and code.";

async function codeFrom(client: Client, name: string, invoiceId: string, today = "2026-12-10") {
  const preview = await client.callTool({ name, arguments: { invoiceId, today } });
  expect(preview.isError).toBeFalsy();
  return (preview.structuredContent as { confirmation: { code: string } }).confirmation.code;
}

describe("finalise_invoice without a confirmation code", () => {
  it("changes nothing and previews the number, the dates and the total with a code", async () => {
    const { cookie } = await signUp();
    const { id, clientId } = await draftFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, today: "2026-12-10" } });

    expect(result.isError).toBeFalsy();
    expect(await invoices(cookie)).toMatchObject([{ id, status: "draft", number: null }]);
    const { confirmation, ...preview } = result.structuredContent as { confirmation: { code: string; expiresAt: string } };
    expect(preview).toEqual({
      finalised: false,
      finalisation: {
        invoiceId: id,
        client: { id: clientId, name: "Acme" },
        number: "2026-0001",
        invoiceDate: "2026-12-10",
        dueDate: "2027-01-09",
        total: { amount: 18150, currency: "EUR" },
      },
    });
    expect(confirmation.code).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(result.content).toEqual([
      {
        type: "text",
        text: `Finalising this draft cannot be undone: it becomes invoice 2026-0001 for Acme, dated 10 Dec 2026, due 9 Jan 2027, total €181.50. Nothing has been finalised yet. To finalise it, ask the user and call finalise_invoice again with the confirmation code ${confirmation.code} within 10 minutes.`,
      },
    ]);
  });

  it("gives no code for an invoice that is already finalised, with the app's message", async () => {
    const { cookie } = await signUp();
    const { id } = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id } });

    expect(result).toMatchObject(refusal("This invoice is finalised and can no longer be changed or deleted."));
  });
});

describe("finalise_invoice with a confirmation code", () => {
  it("carries the destructive hint", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const { tools } = await client.listTools();

    expect(tools.find(({ name }) => name === "finalise_invoice")?.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
  });

  it("finalises the draft it previewed, as the app does, with its audit record naming the app", async () => {
    const { cookie, session } = await signUp();
    const { id } = await draftFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "finalise_invoice", id);

    const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, today: "2026-12-10", confirmationCode: code } });

    expect(result.isError).toBeFalsy();
    const shown = await invoiceShown(cookie, id);
    expect(shown).toMatchObject({ status: "finalised", number: "2026-0001", invoiceDate: "2026-12-10", dueDate: "2027-01-09" });
    expect(result.structuredContent).toMatchObject({ finalised: true, finalisation: { number: "2026-0001" }, invoice: { id, status: "finalised" } });
    expect(result.content).toEqual([{ type: "text", text: "Finalised invoice 2026-0001 for Acme, dated 10 Dec 2026, due 9 Jan 2027, total €181.50. It has not been sent." }]);
    expect((await auditOf(session.workspaceId, id)).at(-1)).toEqual({ action: "invoice.finalised", actorApp: "Test Agent" });
  });

  it("refuses a code it never gave and changes nothing", async () => {
    const { cookie } = await signUp();
    const { id } = await draftFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, confirmationCode: "not-a-code" } });

    expect(result).toMatchObject(refusal(`This confirmation code is not valid for this action. ${askAgain}`));
    expect(await invoices(cookie)).toMatchObject([{ id, status: "draft" }]);
  });

  it("refuses the code of another tool", async () => {
    const { cookie, session } = await signUp();
    const { id: invoiceId, projectId } = await draftFor(cookie);
    const entry = (await (await post("/v1/time-entries", { projectId, date: "2026-12-02", duration: "1" }, cookie)).json()) as { id: string };
    const { client } = await connect(cookie);
    const preview = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: entry.id } });
    const { code } = (preview.structuredContent as { confirmation: { code: string } }).confirmation;

    const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId, confirmationCode: code } });

    expect(result).toMatchObject(refusal(`This confirmation code is not valid for this action. ${askAgain}`));
    expect(await auditOf(session.workspaceId, invoiceId)).toHaveLength(1);
  });

  it("refuses a code when the draft's total changed after the preview", async () => {
    const { cookie } = await signUp();
    const { id } = await draftFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "finalise_invoice", id);
    await send("POST", `/v1/invoices/${id}/lines`, { description: "Licence", quantity: "1", unitPrice: { amount: 5000, currency: "EUR" } }, cookie);

    const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, today: "2026-12-10", confirmationCode: code } });

    expect(result).toMatchObject(refusal(`What this confirmation code previewed has changed since, so it no longer confirms anything. ${askAgain}`));
    expect(await invoices(cookie)).toMatchObject([{ id, status: "draft" }]);
  });

  it("refuses a code when the draft's dates changed after the preview", async () => {
    const { cookie } = await signUp();
    const { id } = await draftFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "finalise_invoice", id);
    await send("PATCH", `/v1/invoices/${id}`, { dueDate: "2026-12-31" }, cookie);

    const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, today: "2026-12-10", confirmationCode: code } });

    expect(result).toMatchObject(refusal(`What this confirmation code previewed has changed since, so it no longer confirms anything. ${askAgain}`));
    expect(await invoices(cookie)).toMatchObject([{ id, status: "draft" }]);
  });

  it("refuses a code when the number it previewed was taken by another invoice since", async () => {
    const { cookie } = await signUp();
    const { id, clientId } = await draftFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "finalise_invoice", id);
    const other = (await (await post("/v1/clients", { ...acme, name: "Globex" }, cookie)).json()) as { id: string };
    const project = (await (
      await post("/v1/projects", { clientId: other.id, name: "Shop", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie)
    ).json()) as { id: string };
    await post("/v1/time-entries", { projectId: project.id, date: "2026-11-03", duration: "1" }, cookie);
    const otherDraft = (await (await post("/v1/invoices", { clientId: other.id, from: "2026-11-01", to: "2026-11-30" }, cookie)).json()) as { id: string };
    await send("POST", `/v1/invoices/${otherDraft.id}/finalise?today=2026-12-10`, {}, cookie);

    const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, today: "2026-12-10", confirmationCode: code } });

    expect(clientId).not.toBe(other.id);
    expect(result).toMatchObject(refusal(`What this confirmation code previewed has changed since, so it no longer confirms anything. ${askAgain}`));
  });

  it("refuses a code when the client's language changed after the preview, which the draft follows", async () => {
    const { cookie } = await signUp();
    const { id, clientId } = await draftFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "finalise_invoice", id);
    expect((await send("PUT", `/v1/clients/${clientId}`, { ...acme, language: "nl" }, cookie)).status).toBe(200);

    const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, today: "2026-12-10", confirmationCode: code } });

    expect(result).toMatchObject(refusal(`What this confirmation code previewed has changed since, so it no longer confirms anything. ${askAgain}`));
    expect(await invoices(cookie)).toMatchObject([{ id, status: "draft" }]);
  });

  it("refuses a code that was used before", async () => {
    const { cookie } = await signUp();
    const { id } = await draftFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "finalise_invoice", id);
    await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, today: "2026-12-10", confirmationCode: code } });

    const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, today: "2026-12-10", confirmationCode: code } });

    expect(result).toMatchObject(refusal(`This confirmation code has already been used. ${askAgain}`));
  });

  it("refuses a code after 10 minutes", async () => {
    const { cookie, session } = await signUp();
    const { id } = await draftFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "finalise_invoice", id);
    await inWorkspaceOf(session.workspaceId, (sql) => sql`update confirmations set expires_at = now() - interval '1 second'`);

    const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, today: "2026-12-10", confirmationCode: code } });

    expect(result).toMatchObject(refusal(`This confirmation code has expired: a code is valid for 10 minutes. ${askAgain}`));
    expect(await invoices(cookie)).toMatchObject([{ id, status: "draft" }]);
  });
});

describe("credit_invoice without a confirmation code", () => {
  it("changes nothing and previews the credit note's amount and the invoice it credits with a code", async () => {
    const { cookie } = await signUp();
    const { id, clientId } = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "credit_invoice", arguments: { invoiceId: id, today: "2026-12-11" } });

    expect(result.isError).toBeFalsy();
    expect(await invoices(cookie)).toMatchObject([{ id, status: "finalised" }]);
    const { confirmation, ...preview } = result.structuredContent as { confirmation: { code: string } };
    expect(preview).toEqual({
      credited: false,
      credit: {
        invoice: { id, number: "2026-0001", invoiceDate: "2026-12-10", client: { id: clientId, name: "Acme" } },
        number: "2026-0002",
        date: "2026-12-11",
        total: { amount: -18150, currency: "EUR" },
      },
    });
    expect(result.content).toEqual([
      {
        type: "text",
        text: `Crediting invoice 2026-0001 of 10 Dec 2026 for Acme cannot be undone: it makes credit note 2026-0002, dated 11 Dec 2026, total -€181.50, and frees the invoice's time entries to be invoiced again. Nothing has been credited yet. To credit it, ask the user and call credit_invoice again with the confirmation code ${confirmation.code} within 10 minutes.`,
      },
    ]);
  });

  it("gives no code for a draft, with the app's message", async () => {
    const { cookie } = await signUp();
    const { id } = await draftFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "credit_invoice", arguments: { invoiceId: id } });

    expect(result).toMatchObject(refusal("Only a finalised invoice can be credited; a draft or a credit note cannot."));
  });
});

describe("credit_invoice with a confirmation code", () => {
  it("carries the destructive hint", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const { tools } = await client.listTools();

    expect(tools.find(({ name }) => name === "credit_invoice")?.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
  });

  it("credits the invoice it previewed, as the app does, with its audit records naming the app", async () => {
    const { cookie, session } = await signUp();
    const { id } = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "credit_invoice", id, "2026-12-11");

    const result = await client.callTool({ name: "credit_invoice", arguments: { invoiceId: id, today: "2026-12-11", confirmationCode: code } });

    expect(result.isError).toBeFalsy();
    const { creditNote } = result.structuredContent as { creditNote: { id: string } };
    expect(creditNote).toEqual(await invoiceShown(cookie, creditNote.id, "2026-12-11"));
    expect(creditNote).toMatchObject({ status: "credit_note", number: "2026-0002", creditedInvoice: { id } });
    expect(await invoiceShown(cookie, id)).toMatchObject({ status: "credited" });
    expect(result.content).toEqual([
      { type: "text", text: "Credited invoice 2026-0001 of 10 Dec 2026 for Acme with credit note 2026-0002, dated 11 Dec 2026, total -€181.50. It has not been sent." },
    ]);
    expect((await auditOf(session.workspaceId, id)).at(-1)).toEqual({ action: "invoice.credited", actorApp: "Test Agent" });
    expect(await auditOf(session.workspaceId, creditNote.id)).toEqual([{ action: "invoice.credit_note_created", actorApp: "Test Agent" }]);
  });

  it("refuses the code of another invoice", async () => {
    const { cookie } = await signUp();
    const first = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);
    const codeOfDraft = await codeFrom(client, "finalise_invoice", (await draftFor(cookie)).id);

    const result = await client.callTool({ name: "credit_invoice", arguments: { invoiceId: first.id, today: "2026-12-11", confirmationCode: codeOfDraft } });

    expect(result).toMatchObject(refusal(`This confirmation code is not valid for this action. ${askAgain}`));
    expect(await invoiceShown(cookie, first.id)).toMatchObject({ status: "finalised" });
  });

  it("refuses a code it never gave and changes nothing", async () => {
    const { cookie } = await signUp();
    const { id } = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "credit_invoice", arguments: { invoiceId: id, confirmationCode: "not-a-code" } });

    expect(result).toMatchObject(refusal(`This confirmation code is not valid for this action. ${askAgain}`));
    expect(await invoiceShown(cookie, id)).toMatchObject({ status: "finalised" });
  });

  it("refuses a code that was used before", async () => {
    const { cookie } = await signUp();
    const { id } = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "credit_invoice", id, "2026-12-11");
    await client.callTool({ name: "credit_invoice", arguments: { invoiceId: id, today: "2026-12-11", confirmationCode: code } });

    const result = await client.callTool({ name: "credit_invoice", arguments: { invoiceId: id, today: "2026-12-11", confirmationCode: code } });

    expect(result).toMatchObject(refusal(`This confirmation code has already been used. ${askAgain}`));
    expect((await invoices(cookie)).filter(({ status }) => status === "credit_note")).toHaveLength(1);
  });

  it("refuses a code after 10 minutes", async () => {
    const { cookie, session } = await signUp();
    const { id } = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "credit_invoice", id, "2026-12-11");
    await inWorkspaceOf(session.workspaceId, (sql) => sql`update confirmations set expires_at = now() - interval '1 second'`);

    const result = await client.callTool({ name: "credit_invoice", arguments: { invoiceId: id, today: "2026-12-11", confirmationCode: code } });

    expect(result).toMatchObject(refusal(`This confirmation code has expired: a code is valid for 10 minutes. ${askAgain}`));
    expect(await invoiceShown(cookie, id)).toMatchObject({ status: "finalised" });
  });

  it("refuses a code when the invoice was credited after the preview, with the app's message", async () => {
    const { cookie } = await signUp();
    const { id } = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "credit_invoice", id, "2026-12-11");
    await send("POST", `/v1/invoices/${id}/credit?today=2026-12-11`, undefined, cookie);

    const result = await client.callTool({ name: "credit_invoice", arguments: { invoiceId: id, today: "2026-12-11", confirmationCode: code } });

    expect(result).toMatchObject(refusal("This invoice is already credited."));
    expect((await invoices(cookie)).filter(({ status }) => status === "credit_note")).toHaveLength(1);
  });

  it("refuses a code when the credit note's number changed after the preview", async () => {
    const { cookie } = await signUp();
    const { id } = await finalisedInvoiceFor(cookie);
    const { client } = await connect(cookie);
    const code = await codeFrom(client, "credit_invoice", id, "2026-12-11");
    const other = await draftFor(cookie);
    await send("PATCH", `/v1/invoices/${other.id}`, { invoiceDate: "2026-12-11" }, cookie);
    await send("POST", `/v1/invoices/${other.id}/finalise?today=2026-12-11`, {}, cookie);

    const result = await client.callTool({ name: "credit_invoice", arguments: { invoiceId: id, today: "2026-12-11", confirmationCode: code } });

    expect(result).toMatchObject(refusal(`What this confirmation code previewed has changed since, so it no longer confirms anything. ${askAgain}`));
    expect(await invoiceShown(cookie, id)).toMatchObject({ status: "finalised" });
  });
});

describe("invoice tools for an app with read only access", () => {
  it.each([
    ["create_invoice_draft", { clientId: "x", from: "2026-11-01", to: "2026-11-30" }],
    ["mark_invoice_paid", { invoiceId: "x", paidOn: "2026-12-12" }],
    ["finalise_invoice", { invoiceId: "x" }],
    ["credit_invoice", { invoiceId: "x" }],
  ])("refuses %s", async (name, args) => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie, "read_only");

    const result = await client.callTool({ name, arguments: args });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: expect.stringContaining(`${name} is refused`) }] });
  });
});

async function draftInDollars(country: string) {
  const { cookie } = await signUp();
  await send("PUT", "/v1/workspace/settings", { companyName: "Studio", country, defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 }, cookie);
  const client = (await (await post("/v1/clients", { ...acme, currency: "USD" }, cookie)).json()) as { id: string };
  const project = (await (
    await post("/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 12000, currency: "USD" } }, cookie)
  ).json()) as { id: string };
  await post("/v1/time-entries", { projectId: project.id, date: "2019-02-04", duration: "2:00" }, cookie);
  const draft = (await (await post("/v1/invoices", { clientId: client.id, from: "2019-02-01", to: "2019-02-28" }, cookie)).json()) as {
    id: string;
  };
  return { cookie, id: draft.id };
}

async function withoutEcb(work: () => Promise<void>) {
  ecb.reachable = false;
  try {
    await work();
  } finally {
    ecb.reachable = true;
  }
}

const noRate =
  "Huygen has no ECB reference rate for the invoice date to state the VAT in the national currency and could not get one from the ECB. Enter the rate by hand, or try again later.";

describe("finalise_invoice when Huygen has no ECB rate for the invoice date", () => {
  it("names the currency to give a rate for", () =>
    withoutEcb(async () => {
      const { cookie, id } = await draftInDollars("NL");
      const { client } = await connect(cookie);

      const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, today: "2019-03-13" } });

      expect(result).toMatchObject(
        refusal(`${noRate} To finalise at a rate entered by hand, give manualRate with the units of each of these currencies for one euro: USD.`),
      );
    }));

  it("names both currencies of a cross rate", () =>
    withoutEcb(async () => {
      const { cookie, id } = await draftInDollars("SE");
      const { client } = await connect(cookie);

      const result = await client.callTool({ name: "finalise_invoice", arguments: { invoiceId: id, today: "2019-03-13" } });

      expect(result).toMatchObject(
        refusal(`${noRate} To finalise at a rate entered by hand, give manualRate with the units of each of these currencies for one euro: USD, SEK.`),
      );
    }));

  it("previews and finalises at the rate entered by hand", () =>
    withoutEcb(async () => {
      const { cookie, id } = await draftInDollars("NL");
      const { client } = await connect(cookie);
      const preview = await client.callTool({
        name: "finalise_invoice",
        arguments: { invoiceId: id, today: "2019-03-13", manualRate: { USD: "1.1305" } },
      });
      const { code } = (preview.structuredContent as { confirmation: { code: string } }).confirmation;

      const result = await client.callTool({
        name: "finalise_invoice",
        arguments: { invoiceId: id, today: "2019-03-13", manualRate: { USD: "1.1305" }, confirmationCode: code },
      });

      expect(preview.structuredContent).toMatchObject({ finalisation: { total: { amount: 29040, currency: "USD" } } });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        finalised: true,
        invoice: {
          status: "finalised",
          nationalVat: { amount: { amount: 4458, currency: "EUR" }, ratesPerEuro: [{ currency: "USD", perEuro: "1.1305" }], rateSource: "manual", rateDate: "2019-03-13" },
        },
      });
    }));

  it("refuses a code when the rate entered by hand differs from the preview's", () =>
    withoutEcb(async () => {
      const { cookie, id } = await draftInDollars("NL");
      const { client } = await connect(cookie);
      const preview = await client.callTool({
        name: "finalise_invoice",
        arguments: { invoiceId: id, today: "2019-03-13", manualRate: { USD: "1.1305" } },
      });
      const { code } = (preview.structuredContent as { confirmation: { code: string } }).confirmation;

      const result = await client.callTool({
        name: "finalise_invoice",
        arguments: { invoiceId: id, today: "2019-03-13", manualRate: { USD: "1.2" }, confirmationCode: code },
      });

      expect(result).toMatchObject(refusal(`What this confirmation code previewed has changed since, so it no longer confirms anything. ${askAgain}`));
      expect(await invoices(cookie)).toMatchObject([{ id, status: "draft" }]);
    }));
});
