import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { api, expectInvalidInput, get, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const euros = (amount: number) => ({ amount, currency: "EUR" });

async function clientWithProject(cookie: string) {
  const client = (await (await send("POST", "/v1/clients", acme, cookie)).json()) as { id: string };
  const project = (await (
    await send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: euros(9550) }, cookie)
  ).json()) as { id: string };
  return { clientId: client.id, projectId: project.id };
}

async function log(cookie: string, projectId: string, date: string, duration: string) {
  return (await (await send("POST", "/v1/time-entries", { projectId, date, duration }, cookie)).json()) as { id: string };
}

describe("/v1/invoices", () => {
  it("creates a draft from the uninvoiced time of a client in a period, shows it and lists it", async () => {
    const { cookie, email } = await signUp();
    const { clientId, projectId } = await clientWithProject(cookie);
    const entry = await log(cookie, projectId, "2026-11-02", "1:00");

    const created = await send("POST", "/v1/invoices?today=2026-12-10", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie);

    expect(created.status).toBe(201);
    const draft = (await created.json()) as { id: string };
    expect(draft).toEqual({
      id: expect.any(String),
      status: "draft",
      number: null,
      creditNote: null,
      creditedInvoice: null,
      client: { id: clientId, name: "Acme" },
      period: { from: "2026-11-01", to: "2026-11-30" },
      invoiceDate: null,
      dueDate: null,
      includesTimeSpecification: true,
      includesPeople: false,
      taxTreatment: { kind: "standard" },
      language: "en",
      currency: "EUR",
      taxMention: null,
      nationalVat: null,
      vatNumbers: { seller: null, client: null },
      paymentTermDays: 30,
      datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2027-01-09" },
      laterInvoice: null,
      eInvoice: null,
      eInvoiceFormat: "peppol-bis-3",
      sellerContactMissing: true,
      progress: "draft",
      paidOn: null,
      sends: [],
      lines: [
        {
          id: expect.any(String),
          kind: "time",
          description: "Website",
          project: { id: projectId, name: "Website" },
          task: null,
          original: null,
          minutes: 60,
          rate: euros(9550),
          amount: euros(9550),
          vatRate: "21",
          taxCategory: "S",
          entries: [{ id: entry.id, date: "2026-11-02", durationMinutes: 60, note: null, invoicedMinutes: 60, person: email }],
        },
      ],
      taxName: "VAT",
      totals: {
        subtotal: euros(9550),
        vat: [{ category: "S", rate: "21", base: euros(9550), amount: euros(2006) }],
        total: euros(11556),
      },
    });
    const shown = await get(`/v1/invoices/${draft.id}?today=2026-12-10`, { cookie });
    expect(shown.status).toBe(200);
    expect(await shown.json()).toEqual(draft);
    expect(await (await get("/v1/invoices", { cookie })).json()).toEqual({
      invoices: [
        {
          id: draft.id,
          status: "draft",
          number: null,
          client: { id: clientId, name: "Acme" },
          period: { from: "2026-11-01", to: "2026-11-30" },
          invoiceDate: null,
          language: "en",
          currency: "EUR",
          total: euros(11556),
          progress: "draft",
          paidOn: null,
          sends: [],
          peppolStatus: null,
        },
      ],
    });
  });

  it("refuses to change or delete an entry that is on a draft, with a clear message", async () => {
    const { cookie } = await signUp();
    const { clientId, projectId } = await clientWithProject(cookie);
    const entry = await log(cookie, projectId, "2026-11-02", "1:00");
    await send("POST", "/v1/invoices", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie);

    const changed = await send("PUT", `/v1/time-entries/${entry.id}`, { projectId, date: "2026-11-02", duration: "2" }, cookie);
    const deleted = await send("DELETE", `/v1/time-entries/${entry.id}`, undefined, cookie);

    const refusal = { error: "This time entry is on an invoice and can no longer be changed or deleted." };
    expect(changed.status).toBe(409);
    expect(await changed.json()).toEqual(refusal);
    expect(deleted.status).toBe(409);
    expect(await deleted.json()).toEqual(refusal);
    expect(await (await get("/v1/time-entries", { cookie })).json()).toMatchObject({
      days: [{ entries: [{ id: entry.id, durationMinutes: 60, onInvoice: true }] }],
    });
  });

  it("deletes a draft and frees its entries, so they can be changed and put on a new draft", async () => {
    const { cookie } = await signUp();
    const { clientId, projectId } = await clientWithProject(cookie);
    const entry = await log(cookie, projectId, "2026-11-02", "1:00");
    const november = { clientId, from: "2026-11-01", to: "2026-11-30" };
    const draft = (await (await send("POST", "/v1/invoices", november, cookie)).json()) as { id: string };

    const deleted = await send("DELETE", `/v1/invoices/${draft.id}`, undefined, cookie);

    expect(deleted.status).toBe(204);
    expect((await get(`/v1/invoices/${draft.id}`, { cookie })).status).toBe(404);
    expect(await (await get("/v1/invoices", { cookie })).json()).toEqual({ invoices: [] });
    const changed = await send("PUT", `/v1/time-entries/${entry.id}`, { projectId, date: "2026-11-02", duration: "2" }, cookie);
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ id: entry.id, durationMinutes: 120, onInvoice: false });
    expect((await send("POST", "/v1/invoices", november, cookie)).status).toBe(201);
  });

  it("creates no draft when the client has no uninvoiced time in the period", async () => {
    const { cookie } = await signUp();
    const { clientId, projectId } = await clientWithProject(cookie);
    await log(cookie, projectId, "2026-12-02", "1:00");

    const response = await send("POST", "/v1/invoices", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "There is no uninvoiced time for this client in this period." });
    expect(await (await get("/v1/invoices", { cookie })).json()).toEqual({ invoices: [] });
  });

  it("refuses an invalid period with a message for that field", async () => {
    const { cookie } = await signUp();
    const { clientId } = await clientWithProject(cookie);

    const response = await send("POST", "/v1/invoices", { clientId, from: "2026-11-30", to: "2026-11-01" }, cookie);

    await expectInvalidInput(response, { to: "The last day of the period cannot be before the first." });
  });

  it("neither shows, lists nor deletes the invoices of another workspace, nor invoices its clients", async () => {
    const theirs = await signUp();
    const { clientId, projectId } = await clientWithProject(theirs.cookie);
    await log(theirs.cookie, projectId, "2026-11-02", "1:00");
    const november = { clientId, from: "2026-11-01", to: "2026-11-30" };
    const ours = await signUp();

    await expectInvalidInput(await send("POST", "/v1/invoices", november, ours.cookie), { clientId: "Choose a client." });
    const draft = (await (await send("POST", "/v1/invoices", november, theirs.cookie)).json()) as { id: string };
    const shown = await get(`/v1/invoices/${draft.id}`, { cookie: ours.cookie });

    const deleted = await send("DELETE", `/v1/invoices/${draft.id}`, undefined, ours.cookie);

    expect(shown.status).toBe(404);
    expect(await shown.json()).toEqual({ error: "There is no such invoice." });
    expect(deleted.status).toBe(404);
    expect(await deleted.json()).toEqual({ error: "There is no such invoice." });
    expect((await get(`/v1/invoices/${draft.id}`, { cookie: theirs.cookie })).status).toBe(200);
    expect(await (await get("/v1/invoices", { cookie: ours.cookie })).json()).toEqual({ invoices: [] });
  });

  it("sets and clears the invoice date and due date of a draft and leaves its time specification out", async () => {
    const { cookie } = await signUp();
    const { clientId, projectId } = await clientWithProject(cookie);
    await log(cookie, projectId, "2026-11-02", "1:00");
    const draft = (await (await send("POST", "/v1/invoices", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)).json()) as {
      id: string;
    };

    const changed = await send(
      "PATCH",
      `/v1/invoices/${draft.id}?today=2026-12-10`,
      { invoiceDate: "2026-12-01", dueDate: "2026-12-20", includesTimeSpecification: false },
      cookie,
    );

    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({
      invoiceDate: "2026-12-01",
      dueDate: "2026-12-20",
      includesTimeSpecification: false,
      datesThatApply: { invoiceDate: "2026-12-01", dueDate: "2026-12-20" },
    });
    const cleared = await send("PATCH", `/v1/invoices/${draft.id}?today=2026-12-10`, { dueDate: null }, cookie);
    expect(await cleared.json()).toMatchObject({
      invoiceDate: "2026-12-01",
      dueDate: null,
      includesTimeSpecification: false,
      datesThatApply: { invoiceDate: "2026-12-01", dueDate: "2026-12-31" },
    });
    expect(await (await get(`/v1/invoices/${draft.id}?today=2026-12-10`, { cookie })).json()).toMatchObject({
      dueDate: null,
      datesThatApply: { invoiceDate: "2026-12-01", dueDate: "2026-12-31" },
    });
  });

  it("refuses a date that is not a calendar date and a today that is not a date", async () => {
    const { cookie } = await signUp();
    const { clientId, projectId } = await clientWithProject(cookie);
    await log(cookie, projectId, "2026-11-02", "1:00");
    const draft = (await (await send("POST", "/v1/invoices", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)).json()) as {
      id: string;
    };

    await expectInvalidInput(await send("PATCH", `/v1/invoices/${draft.id}`, { invoiceDate: "1 December" }, cookie), {
      invoiceDate: "Enter the invoice date, such as 2026-12-01, or leave it empty for the day you finalise.",
    });
    await expectInvalidInput(await send("PATCH", `/v1/invoices/${draft.id}`, { includesTimeSpecification: "no" }, cookie), {
      includesTimeSpecification: "Choose whether the PDF includes the time specification.",
    });
    await expectInvalidInput(await get(`/v1/invoices/${draft.id}?today=tomorrow`, { cookie }), {
      today: "Give today's date, such as 2026-12-10.",
    });
  });

  it("shows who did the work only when the draft says so, off by default, and refuses another value", async () => {
    const { cookie } = await signUp();
    const { clientId, projectId } = await clientWithProject(cookie);
    await log(cookie, projectId, "2026-11-02", "1:00");
    const draft = (await (await send("POST", "/v1/invoices", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)).json()) as {
      id: string;
      includesPeople: boolean;
      lines: { entries: { person: string | null }[] }[];
    };
    expect(draft.includesPeople).toBe(false);
    expect(draft.lines[0]!.entries[0]!.person).toEqual(expect.stringContaining("@"));

    const changed = await send("PATCH", `/v1/invoices/${draft.id}`, { includesPeople: true }, cookie);

    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ includesPeople: true, includesTimeSpecification: true });
    expect(await (await get(`/v1/invoices/${draft.id}`, { cookie })).json()).toMatchObject({ includesPeople: true });
    await expectInvalidInput(await send("PATCH", `/v1/invoices/${draft.id}`, { includesPeople: "yes" }, cookie), {
      includesPeople: "Choose whether the time specification shows who did the work.",
    });
  });

  it("does not change the draft of another workspace", async () => {
    const theirs = await signUp();
    const { clientId, projectId } = await clientWithProject(theirs.cookie);
    await log(theirs.cookie, projectId, "2026-11-02", "1:00");
    const draft = (await (
      await send("POST", "/v1/invoices", { clientId, from: "2026-11-01", to: "2026-11-30" }, theirs.cookie)
    ).json()) as { id: string };
    const ours = await signUp();

    const changed = await send("PATCH", `/v1/invoices/${draft.id}`, { includesTimeSpecification: false }, ours.cookie);

    expect(changed.status).toBe(404);
    expect(await (await get(`/v1/invoices/${draft.id}`, { cookie: theirs.cookie })).json()).toMatchObject({
      includesTimeSpecification: true,
    });
  });

  it("refuses a visitor without a session", async () => {
    expect((await send("PATCH", `/v1/invoices/${randomUUID()}`, {})).status).toBe(401);
    expect((await api.request("/v1/invoices")).status).toBe(401);
    expect((await send("POST", "/v1/invoices", {})).status).toBe(401);
    expect((await api.request(`/v1/invoices/${randomUUID()}`)).status).toBe(401);
    expect((await send("DELETE", `/v1/invoices/${randomUUID()}`, undefined)).status).toBe(401);
    expect((await send("POST", `/v1/invoices/${randomUUID()}/finalise`, {})).status).toBe(401);
    expect((await send("POST", `/v1/invoices/${randomUUID()}/credit`, {})).status).toBe(401);
  });
});

describe("/v1/invoices/{id}/finalise", () => {
  async function draftOf(cookie: string) {
    const { clientId, projectId } = await clientWithProject(cookie);
    const entry = await log(cookie, projectId, "2026-11-02", "1:00");
    const draft = (await (
      await send("POST", "/v1/invoices?today=2026-12-10", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)
    ).json()) as { id: string };
    return { draft, entry, projectId };
  }

  it("gives the draft the next number of the year and fixes its dates, after which it is listed as finalised", async () => {
    const { cookie } = await signUp();
    const { draft } = await draftOf(cookie);

    const response = await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: draft.id,
      status: "finalised",
      number: "2026-0001",
      invoiceDate: "2026-12-10",
      dueDate: "2027-01-09",
      datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2027-01-09" },
    });
    expect(await (await get("/v1/invoices", { cookie })).json()).toMatchObject({
      invoices: [{ id: draft.id, status: "finalised", number: "2026-0001", invoiceDate: "2026-12-10", total: euros(11556) }],
    });
  });

  it("refuses to finalise, change or delete a finalised invoice, or to change its time entries", async () => {
    const { cookie } = await signUp();
    const { draft, entry, projectId } = await draftOf(cookie);
    await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie);

    const refusal = { error: "This invoice is finalised and can no longer be changed or deleted." };
    for (const response of [
      await send("POST", `/v1/invoices/${draft.id}/finalise`, {}, cookie),
      await send("PATCH", `/v1/invoices/${draft.id}`, { includesTimeSpecification: false }, cookie),
      await send("DELETE", `/v1/invoices/${draft.id}`, undefined, cookie),
    ]) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(refusal);
    }
    expect((await send("PUT", `/v1/time-entries/${entry.id}`, { projectId, date: "2026-11-02", duration: "2" }, cookie)).status).toBe(409);
  });

  it("refuses to finalise a reverse charge draft while the client has no VAT number, and finalises it once added", async () => {
    const { cookie } = await signUp();
    const { clientId, projectId } = await clientWithProject(cookie);
    await send("PUT", `/v1/clients/${clientId}`, { ...acme, fixedTaxTreatment: { kind: "reverse_charge" } }, cookie);
    await log(cookie, projectId, "2026-11-02", "1:00");
    const draft = (await (
      await send("POST", "/v1/invoices?today=2026-12-10", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)
    ).json()) as { id: string };

    const refused = await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "A reverse charge invoice needs the client's VAT number. Add it to the client, then finalise." });

    await send("PUT", `/v1/clients/${clientId}`, { ...acme, vatNumber: "DE123456789", fixedTaxTreatment: { kind: "reverse_charge" } }, cookie);

    expect((await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie)).status).toBe(200);
  });

  it("does not finalise the draft of another workspace and refuses a today that is not a date", async () => {
    const { cookie } = await signUp();
    const { draft } = await draftOf(cookie);
    const stranger = await signUp();

    const theirs = await send("POST", `/v1/invoices/${draft.id}/finalise`, {}, stranger.cookie);
    expect(theirs.status).toBe(404);
    await expectInvalidInput(await send("POST", `/v1/invoices/${draft.id}/finalise?today=soon`, {}, cookie), {
      today: expect.any(String),
    });
    expect(await (await get(`/v1/invoices/${draft.id}`, { cookie })).json()).toMatchObject({ status: "draft", number: null });
  });
});

describe("/v1/invoices/{id}/credit", () => {
  async function finalisedInvoiceOf(cookie: string) {
    const { clientId, projectId } = await clientWithProject(cookie);
    const entry = await log(cookie, projectId, "2026-11-02", "1:00");
    const draft = (await (
      await send("POST", "/v1/invoices?today=2026-12-01", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)
    ).json()) as { id: string };
    await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-01`, {}, cookie);
    return { clientId, entry, invoice: draft };
  }

  it("makes a credit note with the next number and negated lines, and marks the original as credited", async () => {
    const { cookie } = await signUp();
    const { clientId, entry, invoice } = await finalisedInvoiceOf(cookie);

    const response = await send("POST", `/v1/invoices/${invoice.id}/credit?today=2026-12-10`, {}, cookie);

    expect(response.status).toBe(201);
    const creditNote = (await response.json()) as { id: string };
    expect(creditNote).toMatchObject({
      status: "credit_note",
      number: "2026-0002",
      invoiceDate: "2026-12-10",
      creditNote: null,
      creditedInvoice: { id: invoice.id, number: "2026-0001", invoiceDate: "2026-12-01" },
      taxTreatment: { kind: "standard" },
      lines: [{ minutes: -60, rate: euros(9550), amount: euros(-9550), vatRate: "21", taxCategory: "S", entries: [] }],
      totals: { subtotal: euros(-9550), vat: [{ category: "S", rate: "21", base: euros(-9550), amount: euros(-2006) }], total: euros(-11556) },
    });
    expect(await (await get(`/v1/invoices/${invoice.id}?today=2026-12-10`, { cookie })).json()).toMatchObject({
      status: "credited",
      creditNote: { id: creditNote.id, number: "2026-0002" },
      creditedInvoice: null,
      lines: [{ entries: [{ id: entry.id }] }],
    });
    expect(await (await get("/v1/invoices", { cookie })).json()).toMatchObject({
      invoices: [
        { id: creditNote.id, status: "credit_note", number: "2026-0002", total: euros(-11556) },
        { id: invoice.id, status: "credited", number: "2026-0001", total: euros(11556) },
      ],
    });
    const again = await send("POST", "/v1/invoices?today=2026-12-10", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie);
    expect(again.status).toBe(201);
    expect(await again.json()).toMatchObject({ lines: [{ entries: [{ id: entry.id }] }] });
  });

  it("refuses to credit an invoice twice, a draft or a credit note", async () => {
    const { cookie } = await signUp();
    const { clientId, invoice } = await finalisedInvoiceOf(cookie);
    const creditNote = (await (await send("POST", `/v1/invoices/${invoice.id}/credit`, {}, cookie)).json()) as { id: string };
    const draft = (await (
      await send("POST", "/v1/invoices", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)
    ).json()) as { id: string };

    const twice = await send("POST", `/v1/invoices/${invoice.id}/credit`, {}, cookie);
    expect(twice.status).toBe(409);
    expect(await twice.json()).toEqual({ error: "This invoice is already credited." });
    for (const id of [draft.id, creditNote.id]) {
      const response = await send("POST", `/v1/invoices/${id}/credit`, {}, cookie);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "Only a finalised invoice can be credited; a draft or a credit note cannot." });
    }
  });

  it("does not credit the invoice of another workspace and refuses a today that is not a date", async () => {
    const { cookie } = await signUp();
    const { invoice } = await finalisedInvoiceOf(cookie);
    const stranger = await signUp();

    expect((await send("POST", `/v1/invoices/${invoice.id}/credit`, {}, stranger.cookie)).status).toBe(404);
    await expectInvalidInput(await send("POST", `/v1/invoices/${invoice.id}/credit?today=soon`, {}, cookie), {
      today: expect.any(String),
    });
    expect(await (await get(`/v1/invoices/${invoice.id}`, { cookie })).json()).toMatchObject({ status: "finalised" });
  });
});

describe("the tax treatment of a draft", () => {
  async function reverseChargeDraft() {
    const { cookie } = await signUp();
    await send(
      "PUT",
      "/v1/workspace/settings",
      { companyName: "Studio", country: "NL", vatNumber: "NL123456789B01", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 },
      cookie,
    );
    const berlin = { ...acme, name: "Berlin GmbH", city: "Berlin", country: "DE", vatNumber: "DE123456789" };
    const client = (await (await send("POST", "/v1/clients", berlin, cookie)).json()) as { id: string };
    const project = (await (
      await send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: euros(9550) }, cookie)
    ).json()) as { id: string };
    await log(cookie, project.id, "2026-11-02", "1:00");
    const draft = (await (
      await send("POST", "/v1/invoices?today=2026-12-10", { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, cookie)
    ).json()) as { id: string; lines: { id: string }[] };
    return { cookie, berlin, clientId: client.id, draft };
  }

  it("takes reverse charge from a client in another EU country with a VAT number, with the mention and both VAT numbers", async () => {
    const { draft } = await reverseChargeDraft();

    expect(draft).toMatchObject({
      taxTreatment: { kind: "reverse_charge" },
      taxMention: "Reverse charge",
      vatNumbers: { seller: "NL123456789B01", client: "DE123456789" },
      lines: [{ vatRate: "0", taxCategory: "AE" }],
      totals: { vat: [{ category: "AE", rate: "0", base: euros(9550), amount: euros(0) }], total: euros(9550) },
    });
  });

  it("refuses a change of a line's rate", async () => {
    const { cookie, draft } = await reverseChargeDraft();

    const response = await send("PATCH", `/v1/invoices/${draft.id}/lines/${draft.lines[0]!.id}`, { vatRate: "21" }, cookie);

    await expectInvalidInput(response, {
      vatRate: "Lines have no tax under reverse charge, so the rate cannot be changed.",
    });
  });

  it("follows its client to standard, and back", async () => {
    const { cookie, berlin, clientId, draft } = await reverseChargeDraft();

    await send("PUT", `/v1/clients/${clientId}`, { ...berlin, vatNumber: null }, cookie);
    expect(await (await get(`/v1/invoices/${draft.id}?today=2026-12-10`, { cookie })).json()).toMatchObject({
      taxTreatment: { kind: "standard" },
      taxMention: null,
      lines: [{ vatRate: "21", taxCategory: "S" }],
    });

    await send("PUT", `/v1/clients/${clientId}`, berlin, cookie);
    expect(await (await get(`/v1/invoices/${draft.id}?today=2026-12-10`, { cookie })).json()).toMatchObject({
      taxTreatment: { kind: "reverse_charge" },
      lines: [{ vatRate: "0", taxCategory: "AE" }],
    });
  });
});
