import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { expectInvalidInput, get, post, send, signUp } from "./api";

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
};

async function workspace() {
  const { cookie } = await signUp();
  expect((await send("PUT", "/v1/workspace/settings", ghent, cookie)).status).toBe(200);
  const client = { name: "Antwerpen NV", street: "Meir 1", postalCode: "2000", city: "Antwerpen", country: "BE", vatNumber: null };
  const { id: clientId } = (await (await post("/v1/clients", client, cookie)).json()) as { id: string };
  const project = (await (
    await post("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie)
  ).json()) as { id: string };
  return { cookie, clientId, projectId: project.id };
}

async function draftOn({ cookie, clientId, projectId }: Awaited<ReturnType<typeof workspace>>, date: string) {
  await post("/v1/time-entries", { projectId, date, duration: "2:00" }, cookie);
  const { id } = (await (await post("/v1/invoices?today=2026-12-01", { clientId, from: date, to: date }, cookie)).json()) as {
    id: string;
  };
  return id;
}

async function finalisedOn(context: Awaited<ReturnType<typeof workspace>>, date: string) {
  const id = await draftOn(context, date);
  expect((await post(`/v1/invoices/${id}/finalise?today=2026-12-01`, {}, context.cookie)).status).toBe(200);
  return id;
}

async function sentOn(context: Awaited<ReturnType<typeof workspace>>, date: string) {
  const id = await finalisedOn(context, date);
  expect((await post(`/v1/invoices/${id}/sends?today=2026-12-02`, {}, context.cookie)).status).toBe(201);
  return id;
}

const shown = async (cookie: string, id: string, today: string) =>
  (await (await get(`/v1/invoices/${id}?today=${today}`, { cookie })).json()) as { progress: string; paidOn: string | null };

describe("/v1/invoices/{id}/payment", () => {
  it("sets the payment date of a sent invoice, which makes it paid", async () => {
    const context = await workspace();
    const id = await sentOn(context, "2026-11-03");

    const paid = await send("PUT", `/v1/invoices/${id}/payment?today=2027-01-05`, { paidOn: "2027-01-04" }, context.cookie);

    expect(paid.status).toBe(200);
    expect(await paid.json()).toMatchObject({ id, paidOn: "2027-01-04", progress: "paid" });
    expect(await shown(context.cookie, id, "2027-01-05")).toMatchObject({ paidOn: "2027-01-04", progress: "paid" });
  });

  it("clears the payment date, which makes the invoice overdue again after its due date", async () => {
    const context = await workspace();
    const id = await sentOn(context, "2026-11-03");
    await send("PUT", `/v1/invoices/${id}/payment`, { paidOn: "2026-12-20" }, context.cookie);

    const cleared = await send("DELETE", `/v1/invoices/${id}/payment?today=2027-01-01`, undefined, context.cookie);

    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({ id, paidOn: null, progress: "overdue" });
  });

  it("refuses a payment date that is not a date", async () => {
    const context = await workspace();
    const id = await sentOn(context, "2026-11-03");

    const paid = await send("PUT", `/v1/invoices/${id}/payment`, { paidOn: "yesterday" }, context.cookie);

    await expectInvalidInput(paid, { paidOn: "Give the payment date, such as 2026-12-10." });
  });

  it("refuses a draft and a credit note", async () => {
    const context = await workspace();
    const draft = await draftOn(context, "2026-11-03");
    const invoice = await sentOn(context, "2026-11-04");
    const creditNote = (await (await post(`/v1/invoices/${invoice}/credit?today=2026-12-03`, {}, context.cookie)).json()) as { id: string };

    for (const id of [draft, creditNote.id]) {
      const paid = await send("PUT", `/v1/invoices/${id}/payment`, { paidOn: "2026-12-10" }, context.cookie);
      expect(paid.status).toBe(409);
      expect(await paid.json()).toEqual({ error: "Only a finalised invoice can be paid; a draft or a credit note cannot." });
      expect((await send("DELETE", `/v1/invoices/${id}/payment`, undefined, context.cookie)).status).toBe(409);
    }
  });

  it("does not know the invoice of another workspace, and needs a session", async () => {
    const context = await workspace();
    const id = await sentOn(context, "2026-11-03");
    const { cookie: other } = await signUp();

    expect((await send("PUT", `/v1/invoices/${id}/payment`, { paidOn: "2026-12-10" }, other)).status).toBe(404);
    expect((await send("PUT", `/v1/invoices/${randomUUID()}/payment`, { paidOn: "2026-12-10" }, other)).status).toBe(404);
    expect((await send("DELETE", `/v1/invoices/${id}/payment`, undefined, other)).status).toBe(404);
    expect((await send("PUT", `/v1/invoices/${id}/payment`, { paidOn: "2026-12-10" })).status).toBe(401);
  });
});

describe("/v1/invoices filtered on progress", () => {
  async function everyProgress() {
    const context = await workspace();
    const draft = await draftOn(context, "2026-11-02");
    const finalised = await finalisedOn(context, "2026-11-03");
    const overdue = await sentOn(context, "2026-11-04");
    const paid = await sentOn(context, "2026-11-05");
    await send("PUT", `/v1/invoices/${paid}/payment`, { paidOn: "2026-12-20" }, context.cookie);
    return { ...context, draft, finalised, overdue, paid };
  }

  const listed = async (cookie: string, query: string) => {
    const response = await get(`/v1/invoices?${query}`, { cookie });
    expect(response.status).toBe(200);
    return ((await response.json()) as { invoices: { id: string; progress: string }[] }).invoices;
  };

  it("shows the progress of every invoice on the given day", async () => {
    const { cookie, draft, finalised, overdue, paid } = await everyProgress();

    const invoices = await listed(cookie, "today=2027-01-01");

    expect(Object.fromEntries(invoices.map(({ id, progress }) => [id, progress]))).toEqual({
      [draft]: "draft",
      [finalised]: "finalised",
      [overdue]: "overdue",
      [paid]: "paid",
    });
  });

  it("keeps the open and the overdue invoices", async () => {
    const { cookie, overdue } = await everyProgress();

    expect((await listed(cookie, "progress=open&today=2026-12-31")).map(({ id, progress }) => ({ id, progress }))).toEqual([
      { id: overdue, progress: "sent" },
    ]);
    expect(await listed(cookie, "progress=overdue&today=2026-12-31")).toEqual([]);
    expect((await listed(cookie, "progress=overdue&today=2027-01-01")).map(({ id }) => id)).toEqual([overdue]);
  });

  it("refuses an unknown filter", async () => {
    const { cookie } = await workspace();

    expect((await get("/v1/invoices?progress=late", { cookie })).status).toBe(422);
  });
});
