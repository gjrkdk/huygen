import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { get, joined, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

async function draftWithTheWorkOfTwo() {
  const owner = await signUp();
  const colleague = await joined(owner.cookie, "member");
  const client = (await (await send("POST", "/v1/clients", acme, owner.cookie)).json()) as { id: string };
  const project = (await (
    await send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } }, owner.cookie)
  ).json()) as { id: string };
  for (const [cookie, date, note] of [
    [owner.cookie, "2026-11-02", "Kick-off"],
    [colleague.cookie, "2026-11-03", "Wireframes"],
  ] as const) {
    expect((await send("POST", "/v1/time-entries", { projectId: project.id, date, duration: "1:00", note }, cookie)).status).toBe(201);
  }
  const draft = (await (
    await send("POST", "/v1/invoices?today=2026-12-10", { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, owner.cookie)
  ).json()) as { id: string };
  return { owner, colleague, draft };
}

async function pdfTextOf(invoiceId: string, cookie: string) {
  const response = await get(`/v1/invoices/${invoiceId}/pdf?today=2026-12-10`, { cookie });
  expect(response.status).toBe(200);
  return (await extractText(await getDocumentProxy(new Uint8Array(await response.arrayBuffer())), { mergePages: true })).text;
}

describe("who did the work on an invoice", () => {
  it("is in the PDF of a draft only once the admin turns it on", async () => {
    const { owner, colleague, draft } = await draftWithTheWorkOfTwo();

    const off = await pdfTextOf(draft.id, owner.cookie);
    expect(off).toContain("Wireframes");
    expect(off).not.toContain("Grace Hopper");
    expect(off).not.toContain(owner.email);

    expect((await send("PATCH", `/v1/invoices/${draft.id}`, { includesPeople: true }, owner.cookie)).status).toBe(200);

    const on = await pdfTextOf(draft.id, owner.cookie);
    expect(on).toContain("Grace Hopper");
    expect(on).not.toContain(colleague.email);
    expect(on).not.toMatch(/[–—]/);
  }, 30_000);

  it("cannot be changed by a member", async () => {
    const { colleague, draft } = await draftWithTheWorkOfTwo();

    expect((await send("PATCH", `/v1/invoices/${draft.id}`, { includesPeople: true }, colleague.cookie)).status).toBe(403);
  });

  it("is fixed by finalising, and a credit note never shows it", async () => {
    const { owner, draft } = await draftWithTheWorkOfTwo();
    await send("PATCH", `/v1/invoices/${draft.id}`, { includesPeople: true }, owner.cookie);
    expect((await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, owner.cookie)).status).toBe(200);

    const refused = await send("PATCH", `/v1/invoices/${draft.id}`, { includesPeople: false }, owner.cookie);
    expect(refused.status).toBe(409);
    expect(await (await get(`/v1/invoices/${draft.id}`, { cookie: owner.cookie })).json()).toMatchObject({ includesPeople: true });

    const credited = await send("POST", `/v1/invoices/${draft.id}/credit?today=2026-12-10`, {}, owner.cookie);
    expect(credited.status).toBe(201);
    expect(await credited.json()).toMatchObject({ status: "credit_note", includesPeople: false });
  }, 30_000);
});
