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

describe("POST /v1/invoices/{id}/lines", () => {
  it("adds a manual line with a quantity with decimals, the workspace VAT rate by default, and a discount line", async () => {
    const { cookie } = await signUp();
    const { draft } = await draftWithTwoLines(cookie);

    const licence = await send(
      "POST",
      `/v1/invoices/${draft.id}/lines?today=2026-12-10`,
      { description: "Licence", quantity: "2.5", unitPrice: euros(1999) },
      cookie,
    );
    const discounted = await send(
      "POST",
      `/v1/invoices/${draft.id}/lines?today=2026-12-10`,
      { description: "Discount", quantity: "1", unitPrice: euros(-5000), vatRate: "21" },
      cookie,
    );

    expect(licence.status).toBe(201);
    expect(discounted.status).toBe(201);
    const invoice = (await discounted.json()) as { lines: Line[]; totals: unknown };
    expect(invoice.lines.slice(2)).toEqual([
      {
        id: expect.any(String),
        kind: "manual",
        description: "Licence",
        quantity: "2.5",
        unitPrice: euros(1999),
        amount: euros(4998),
        vatRate: "21",
        taxCategory: "S",
      },
      {
        id: expect.any(String),
        kind: "manual",
        description: "Discount",
        quantity: "1",
        unitPrice: euros(-5000),
        amount: euros(-5000),
        vatRate: "21",
        taxCategory: "S",
      },
    ]);
    expect(invoice.totals).toEqual({
      subtotal: euros(63250 + 8000 + 4998 - 5000),
      vat: [{ category: "S", rate: "21", base: euros(71248), amount: euros(14962) }],
      total: euros(86210),
    });
    expect(await (await get(`/v1/invoices/${draft.id}?today=2026-12-10`, { cookie })).json()).toEqual(invoice);
  });

  it("changes the quantity and unit price of a manual line", async () => {
    const { cookie } = await signUp();
    const { draft } = await draftWithTwoLines(cookie);
    const added = (await (
      await send("POST", `/v1/invoices/${draft.id}/lines`, { description: "Licence", quantity: "1", unitPrice: euros(1000) }, cookie)
    ).json()) as { lines: Line[] };

    const changed = await send(
      "PATCH",
      `/v1/invoices/${draft.id}/lines/${added.lines[2]!.id}`,
      { quantity: "0.125", unitPrice: euros(1004) },
      cookie,
    );

    expect(changed.status).toBe(200);
    expect(((await changed.json()) as { lines: Line[] }).lines[2]).toMatchObject({ quantity: "0.125", amount: euros(126) });
  });

  it("refuses an invalid line with a message per field", async () => {
    const { cookie } = await signUp();
    const { draft } = await draftWithTwoLines(cookie);

    const added = await send(
      "POST",
      `/v1/invoices/${draft.id}/lines`,
      { description: " ", quantity: "1.2345", unitPrice: euros(1), vatRate: "x" },
      cookie,
    );

    await expectInvalidInput(added, {
      description: "Enter a description.",
      quantity: "Enter a quantity greater than 0 and at most 1000000, with at most three decimals.",
      vatRate: "Enter a tax rate from 0 to 100, with at most two decimals.",
    });
  });

  it("refuses to add a line to a finalised invoice or to the draft of another workspace", async () => {
    const { cookie } = await signUp();
    const stranger = await signUp();
    const { draft } = await draftWithTwoLines(cookie);
    const line = { description: "Licence", quantity: "1", unitPrice: euros(1000) };

    const theirs = await send("POST", `/v1/invoices/${draft.id}/lines`, line, stranger.cookie);
    await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie);
    const finalised = await send("POST", `/v1/invoices/${draft.id}/lines`, line, cookie);

    expect(theirs.status).toBe(404);
    expect(finalised.status).toBe(409);
    expect((await send("POST", `/v1/invoices/${draft.id}/lines`, line)).status).toBe(401);
  });

  it("shows a manual line in the PDF but not in the time specification", async () => {
    const { cookie } = await signUp();
    const { draft } = await draftWithTwoLines(cookie);
    await send(
      "POST",
      `/v1/invoices/${draft.id}/lines`,
      { description: "Hosting licence", quantity: "2.5", unitPrice: euros(-1999) },
      cookie,
    );

    const response = await get(`/v1/invoices/${draft.id}/pdf?today=2026-12-10`, { cookie });

    const { text } = await extractText(await getDocumentProxy(new Uint8Array(await response.arrayBuffer())), { mergePages: true });
    const specification = text.indexOf("Time specification");
    expect(text.indexOf("Hosting licence")).toBeGreaterThan(-1);
    expect(text.indexOf("Hosting licence")).toBeLessThan(specification);
    expect(text.slice(specification)).not.toContain("Hosting licence");
    for (const expected of ["2.5", "-€19.99", "-€49.98"]) expect(text).toContain(expected);
  });

  it("leaves out the time specification when a draft has only manual lines", async () => {
    const { cookie } = await signUp();
    const { draft, appLine, websiteLine } = await draftWithTwoLines(cookie);
    await send("POST", `/v1/invoices/${draft.id}/lines`, { description: "Fixed fee", quantity: "1", unitPrice: euros(50000) }, cookie);
    await send("DELETE", `/v1/invoices/${draft.id}/lines/${appLine.id}`, undefined, cookie);
    await send("DELETE", `/v1/invoices/${draft.id}/lines/${websiteLine.id}`, undefined, cookie);

    const response = await get(`/v1/invoices/${draft.id}/pdf?today=2026-12-10`, { cookie });

    const { text } = await extractText(await getDocumentProxy(new Uint8Array(await response.arrayBuffer())), { mergePages: true });
    expect(text).toContain("Fixed fee");
    expect(text).not.toContain("Time specification");
  });
});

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
        { category: "S", rate: "21", base: euros(8000), amount: euros(1680) },
        { category: "S", rate: "9", base: euros(50933), amount: euros(4584) },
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
      vatRate: "Enter a tax rate from 0 to 100, with at most two decimals.",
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
    const websiteRow = text.indexOf("Website 5:45 h €110.00");
    const appRow = text.indexOf("App 1:00 h €80.00");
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
