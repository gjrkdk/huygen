import { describe, expect, it } from "vitest";
import { expectInvalidInput, get, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

describe("/v1/workspace/invoice-rounding", () => {
  it("rounds nothing in a new workspace", async () => {
    const { cookie } = await signUp();

    const response = await get("/v1/workspace/invoice-rounding", { cookie });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ stepMinutes: null, direction: "up" });
  });

  it("saves the rounding and bills each entry of a new draft rounded, keeping its real duration", async () => {
    const { cookie } = await signUp();
    const client = (await (await send("POST", "/v1/clients", acme, cookie)).json()) as { id: string };
    const project = (await (
      await send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 6000, currency: "EUR" } }, cookie)
    ).json()) as { id: string };
    await send("POST", "/v1/time-entries", { projectId: project.id, date: "2026-11-02", duration: "0:07" }, cookie);

    const saved = await send("PUT", "/v1/workspace/invoice-rounding", { stepMinutes: 15, direction: "nearest" }, cookie);
    const draft = await send("POST", "/v1/invoices", { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, cookie);

    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ stepMinutes: 15, direction: "nearest" });
    expect(await (await get("/v1/workspace/invoice-rounding", { cookie })).json()).toEqual({ stepMinutes: 15, direction: "nearest" });
    expect(await draft.json()).toMatchObject({
      lines: [{ minutes: 0, amount: { amount: 0, currency: "EUR" }, entries: [{ durationMinutes: 7, invoicedMinutes: 0 }] }],
    });
  });

  it("refuses an unknown step or direction", async () => {
    const { cookie } = await signUp();

    const response = await send("PUT", "/v1/workspace/invoice-rounding", { stepMinutes: 10, direction: "down" }, cookie);

    await expectInvalidInput(response, {
      stepMinutes: "Choose no rounding or a step of 6, 15 or 30 minutes.",
      direction: "Choose to round up or to the nearest step.",
    });
  });
});
