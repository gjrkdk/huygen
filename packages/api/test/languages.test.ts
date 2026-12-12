import { describe, expect, it } from "vitest";
import { expectInvalidInput, get, send, signUp } from "./api";

const studio = { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 };
const berlin = { name: "Berlin GmbH", street: "Hauptstrasse 1", postalCode: "10115", city: "Berlin", country: "DE" };
const languageProblem = "Choose English, Dutch, German or French.";

async function json<Body>(response: Response | Promise<Response>) {
  return (await (await response).json()) as Body;
}

describe("the default language of the workspace", () => {
  it("is English for a new workspace, can be changed and is kept when a change leaves it out", async () => {
    const { cookie } = await signUp();

    expect((await json<{ defaultLanguage: string }>(get("/v1/workspace/settings", { cookie }))).defaultLanguage).toBe("en");
    const changed = await send("PUT", "/v1/workspace/settings", { ...studio, defaultLanguage: "nl" }, cookie);
    expect(changed.status).toBe(200);
    expect(((await changed.json()) as { defaultLanguage: string }).defaultLanguage).toBe("nl");
    await send("PUT", "/v1/workspace/settings", studio, cookie);
    expect((await json<{ defaultLanguage: string }>(get("/v1/workspace/settings", { cookie }))).defaultLanguage).toBe("nl");
  });

  it("refuses a language Huygen does not write invoices in", async () => {
    const { cookie } = await signUp();

    await expectInvalidInput(await send("PUT", "/v1/workspace/settings", { ...studio, defaultLanguage: "es" }, cookie), {
      defaultLanguage: languageProblem,
    });
  });
});

describe("the language of a client", () => {
  it("is French for a new client of a workspace in France, can be changed and is listed", async () => {
    const { cookie } = await signUp();
    await send("PUT", "/v1/workspace/settings", { ...studio, country: "FR" }, cookie);

    const added = await json<{ id: string; language: string }>(send("POST", "/v1/clients", berlin, cookie));
    expect(added.language).toBe("fr");
    const changed = await send("PUT", `/v1/clients/${added.id}`, { ...berlin, language: "de" }, cookie);
    expect(changed.status).toBe(200);
    expect(((await changed.json()) as { language: string }).language).toBe("de");
    const { clients } = await json<{ clients: { language: string }[] }>(get("/v1/clients", { cookie }));
    expect(clients.map(({ language }) => language)).toEqual(["de"]);
  });

  it("refuses a language Huygen does not write invoices in", async () => {
    const { cookie } = await signUp();

    await expectInvalidInput(await send("POST", "/v1/clients", { ...berlin, language: "es" }, cookie), { language: languageProblem });
  });
});

describe("the language of an invoice", () => {
  it("is the client's on a draft, fixed on the finalised invoice and copied to its credit note", async () => {
    const { cookie } = await signUp();
    await send("PUT", "/v1/workspace/settings", studio, cookie);
    const client = await json<{ id: string }>(send("POST", "/v1/clients", { ...berlin, language: "de" }, cookie));
    const project = await json<{ id: string }>(
      send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie),
    );
    await send("POST", "/v1/time-entries", { projectId: project.id, date: "2026-11-02", duration: "1:00" }, cookie);

    const draft = await json<{ id: string; language: string }>(
      send("POST", "/v1/invoices?today=2026-12-10", { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, cookie),
    );
    expect(draft.language).toBe("de");
    const invoice = await json<{ language: string }>(send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie));
    expect(invoice.language).toBe("de");
    await send("PUT", `/v1/clients/${client.id}`, { ...berlin, language: "fr" }, cookie);
    expect((await json<{ language: string }>(get(`/v1/invoices/${draft.id}`, { cookie }))).language).toBe("de");
    const creditNote = await json<{ language: string }>(send("POST", `/v1/invoices/${draft.id}/credit?today=2026-12-11`, {}, cookie));
    expect(creditNote.language).toBe("de");
  });
});
