import { randomUUID } from "node:crypto";
import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { api, expectInvalidInput, get, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const euros = (amount: number) => ({ amount, currency: "EUR" });

interface Line {
  id: string;
  description: string;
}

async function draftWithTwoLines(cookie: string) {
  const client = (await (await send("POST", "/v1/clients", acme, cookie)).json()) as { id: string };
  for (const [name, amount, duration] of [["Website", 11000, "5:45"], ["App", 8000, "1:00"]] as const) {
    const project = (await (
      await send("POST", "/v1/projects", { clientId: client.id, name, hourlyRate: euros(amount) }, cookie)
    ).json()) as { id: string };
    await send("POST", "/v1/time-entries", { projectId: project.id, date: "2026-11-02", duration }, cookie);
  }
  const draft = (await (
    await send("POST", "/v1/invoices", { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, cookie)
  ).json()) as { id: string; lines: [Line, Line] };
  return { draft, appLine: draft.lines[0], websiteLine: draft.lines[1] };
}

describe("/v1/invoices/{id}/lines", () => {
  it("changes a line of a draft, which then shows its original hours and rate", async () => {
    const { cookie } = await signUp();
    const { draft, websiteLine } = await draftWithTwoLines(cookie);

    const changed = await send(
      "PATCH",
      `/v1/invoices/${draft.id}/lines/${websiteLine.id}`,
      { description: "Website redesign", duration: "5:20", rate: euros(9550), vatRate: "9" },
      cookie,
    );

    expect(changed.status).toBe(200);
    const invoice = (await changed.json()) as { lines: Line[]; totals: unknown };
    expect(invoice.lines[1]).toMatchObject({
      id: websiteLine.id,
      description: "Website redesign",
      minutes: 320,
      rate: euros(9550),
      amount: euros(50933),
      vatRate: "9",
      original: { minutes: 345, rate: euros(11000) },
    });
    expect(invoice.totals).toEqual({
      subtotal: euros(58933),
      vat: [
        { rate: "21", base: euros(8000), amount: euros(1680) },
        { rate: "9", base: euros(50933), amount: euros(4584) },
      ],
      total: euros(65197),
    });
    expect(await (await get(`/v1/invoices/${draft.id}`, { cookie })).json()).toEqual(invoice);
  });

  it("refuses an invalid change with a message per field", async () => {
    const { cookie } = await signUp();
    const { draft, websiteLine } = await draftWithTwoLines(cookie);

    const changed = await send(
      "PATCH",
      `/v1/invoices/${draft.id}/lines/${websiteLine.id}`,
      { description: "", duration: "soon", vatRate: "x" },
      cookie,
    );

    await expectInvalidInput(changed, {
      description: "Enter a description.",
      duration: "Enter a duration such as 1:30 or 1.5.",
      vatRate: "Enter a VAT rate from 0 to 100, with at most two decimals.",
    });
  });

  it("deletes a line, but not the last one", async () => {
    const { cookie } = await signUp();
    const { draft, appLine, websiteLine } = await draftWithTwoLines(cookie);

    const deleted = await send("DELETE", `/v1/invoices/${draft.id}/lines/${appLine.id}`, undefined, cookie);
    const last = await send("DELETE", `/v1/invoices/${draft.id}/lines/${websiteLine.id}`, undefined, cookie);
    const gone = await send("DELETE", `/v1/invoices/${draft.id}/lines/${appLine.id}`, undefined, cookie);

    expect(deleted.status).toBe(200);
    expect(((await deleted.json()) as { lines: Line[] }).lines.map((line) => line.id)).toEqual([websiteLine.id]);
    expect(last.status).toBe(409);
    expect(await last.json()).toEqual({ error: "A draft keeps at least one line. Delete the draft instead." });
    expect(gone.status).toBe(404);
    expect(await gone.json()).toEqual({ error: "The invoice has no such line." });
  });

  it("reorders the lines of a draft", async () => {
    const { cookie } = await signUp();
    const { draft, appLine, websiteLine } = await draftWithTwoLines(cookie);

    const reordered = await send("PUT", `/v1/invoices/${draft.id}/line-order`, { lineIds: [websiteLine.id, appLine.id] }, cookie);
    const incomplete = await send("PUT", `/v1/invoices/${draft.id}/line-order`, { lineIds: [appLine.id] }, cookie);

    expect(reordered.status).toBe(200);
    expect(((await reordered.json()) as { lines: Line[] }).lines.map((line) => line.description)).toEqual([
      "Website",
      "App",
    ]);
    await expectInvalidInput(incomplete, { lineIds: "Give every line of the draft once, in the new order." });
    const pdf = await getDocumentProxy(new Uint8Array(await (await get(`/v1/invoices/${draft.id}/pdf`, { cookie })).arrayBuffer()));
    const { text } = await extractText(pdf, { mergePages: true });
    const websiteRow = text.indexOf("Website 5:45 €110.00");
    const appRow = text.indexOf("App 1:00 €80.00");
    expect(websiteRow).toBeGreaterThanOrEqual(0);
    expect(appRow).toBeGreaterThan(websiteRow);
  });

  it("does not touch the drafts of another workspace", async () => {
    const ours = await signUp();
    const theirs = await signUp();
    const { draft, appLine, websiteLine } = await draftWithTwoLines(theirs.cookie);

    const changed = await send("PATCH", `/v1/invoices/${draft.id}/lines/${appLine.id}`, { description: "Mine" }, ours.cookie);
    const deleted = await send("DELETE", `/v1/invoices/${draft.id}/lines/${appLine.id}`, undefined, ours.cookie);
    const reordered = await send(
      "PUT",
      `/v1/invoices/${draft.id}/line-order`,
      { lineIds: [websiteLine.id, appLine.id] },
      ours.cookie,
    );

    for (const response of [changed, deleted, reordered]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "There is no such invoice." });
    }
    expect(await (await get(`/v1/invoices/${draft.id}`, { cookie: theirs.cookie })).json()).toEqual(draft);
  });

  it("refuses to change, delete or reorder the lines of a finalised invoice", async () => {
    const { cookie } = await signUp();
    const { draft, appLine, websiteLine } = await draftWithTwoLines(cookie);
    expect((await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie)).status).toBe(200);

    const changed = await send("PATCH", `/v1/invoices/${draft.id}/lines/${appLine.id}`, { description: "Changed" }, cookie);
    const deleted = await send("DELETE", `/v1/invoices/${draft.id}/lines/${appLine.id}`, undefined, cookie);
    const reordered = await send("PUT", `/v1/invoices/${draft.id}/line-order`, { lineIds: [websiteLine.id, appLine.id] }, cookie);

    for (const response of [changed, deleted, reordered]) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "This invoice is finalised and can no longer be changed or deleted." });
    }
  });

  it("refuses a visitor without a session", async () => {
    const path = `/v1/invoices/${randomUUID()}`;
    expect((await send("PATCH", `${path}/lines/${randomUUID()}`, {})).status).toBe(401);
    expect((await send("DELETE", `${path}/lines/${randomUUID()}`, undefined)).status).toBe(401);
    expect((await send("PUT", `${path}/line-order`, { lineIds: [] })).status).toBe(401);
    expect((await api.request(path)).status).toBe(401);
  });
});
