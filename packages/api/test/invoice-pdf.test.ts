import { randomUUID } from "node:crypto";
import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { formatDate } from "../src/format";
import { api, get, send, signUp } from "./api";

const november = { from: "2026-11-01", to: "2026-11-30" };

async function workspaceWithDraft() {
  const { cookie } = await signUp();
  await send(
    "PUT",
    "/v1/workspace/settings",
    {
      companyName: "Studio Huygens",
      street: "Prinsengracht 2",
      postalCode: "1016 GA",
      city: "Amsterdam",
      country: "NL",
      vatNumber: "NL123456789B01",
      defaultVatRate: "21",
    },
    cookie,
  );
  const client = (await (
    await send(
      "POST",
      "/v1/clients",
      { name: "Acme", street: "Rue Neuve 1", postalCode: "1000", city: "Brussels", country: "BE" },
      cookie,
    )
  ).json()) as { id: string };
  const project = (await (
    await send(
      "POST",
      "/v1/projects",
      { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } },
      cookie,
    )
  ).json()) as { id: string };
  for (const [date, duration, note] of [
    ["2026-11-03", "1:30", "Kick-off"],
    ["2026-11-10", "1:00", "Design review"],
  ]) {
    await send("POST", "/v1/time-entries", { projectId: project.id, date, duration, note }, cookie);
  }
  const draft = (await (await send("POST", "/v1/invoices", { clientId: client.id, ...november }, cookie)).json()) as {
    id: string;
  };
  return { cookie, draft };
}

async function textOf(response: Response) {
  const pdf = await getDocumentProxy(new Uint8Array(await response.arrayBuffer()));
  return (await extractText(pdf, { mergePages: true })).text;
}

describe("/v1/invoices/{id}/pdf", () => {
  it("renders the draft as a PDF with seller, client, lines, totals and a time specification", async () => {
    const { cookie, draft } = await workspaceWithDraft();

    const dayBefore = formatDate(new Date());
    const response = await get(`/v1/invoices/${draft.id}/pdf`, { cookie });
    const dayAfter = formatDate(new Date());

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="draft-invoice-2026-11-01-2026-11-30.pdf"',
    );
    const text = await textOf(response);
    for (const expected of [
      "DRAFT",
      "Studio Huygens",
      "Prinsengracht 2",
      "1016 GA Amsterdam",
      "Netherlands",
      "NL123456789B01",
      "Acme",
      "Rue Neuve 1",
      "1000 Brussels",
      "Belgium",
      "1 Nov 2026 – 30 Nov 2026",
      "Website",
      "2:30",
      "€95.50",
      "21%",
      "€238.75",
      "VAT 21% over €238.75",
      "€50.14",
      "€288.89",
      "Time specification",
      "3 Nov 2026",
      "Kick-off",
      "1:30",
      "10 Nov 2026",
      "Design review",
      "1:00",
    ]) {
      expect(text).toContain(expected);
    }
    expect([dayBefore, dayAfter].some((day) => text.includes(`Date ${day}`))).toBe(true);
    expect(text).not.toMatch(/invoice number/i);
    expect(text.indexOf("Time specification")).toBeGreaterThan(text.indexOf("€288.89"));
  });

  it("does not render the draft of another workspace", async () => {
    const { draft } = await workspaceWithDraft();
    const stranger = await signUp();

    const response = await get(`/v1/invoices/${draft.id}/pdf`, { cookie: stranger.cookie });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "There is no such invoice." });
  });

  it("refuses a visitor without a session", async () => {
    expect((await api.request(`/v1/invoices/${randomUUID()}/pdf`)).status).toBe(401);
  });
});
