import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, inject, it } from "vitest";
import { createApi, type Api } from "../src/index";
import { expectInvalidInput } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

let api: Api;

beforeAll(() => {
  api = createApi({ databaseUrl: inject("databaseUrl"), authSecret: "a-test-secret-that-is-long-enough-for-better-auth" });
});

async function signUp() {
  const response = await api.request("/v1/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: `${randomUUID()}@example.com`, password: "correct horse battery" }),
  });
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

function addClient(cookie: string, body: unknown) {
  return api.request("/v1/clients", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}

function changeClient(cookie: string, id: string, body: unknown) {
  return api.request(`/v1/clients/${id}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}

describe("/v1/clients", () => {
  it("adds a client and lists it", async () => {
    const cookie = await signUp();

    const added = await addClient(cookie, acme);
    const listed = await api.request("/v1/clients", { headers: { cookie } });

    expect(added.status).toBe(201);
    const client = await added.json();
    expect(client).toEqual({ id: expect.any(String), ...acme, vatNumber: null, paymentTermDays: null });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ clients: [client] });
  });

  it("adds a client with a VAT number and a payment term", async () => {
    const response = await addClient(await signUp(), { ...acme, vatNumber: "NL987654321B01", paymentTermDays: 14 });

    expect(await response.json()).toMatchObject({ vatNumber: "NL987654321B01", paymentTermDays: 14 });
  });

  it("changes a client and lists the change", async () => {
    const cookie = await signUp();
    const { id } = (await (await addClient(cookie, acme)).json()) as { id: string };
    const change = { ...acme, name: "Acme B.V.", vatNumber: "NL987654321B01", paymentTermDays: 60 };

    const response = await changeClient(cookie, id, change);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id, ...change });
    expect(await (await api.request("/v1/clients", { headers: { cookie } })).json()).toEqual({ clients: [{ id, ...change }] });
  });

  it("refuses a change with a payment term that is not a whole number of days", async () => {
    const cookie = await signUp();
    const { id } = (await (await addClient(cookie, acme)).json()) as { id: string };

    await expectInvalidInput(await changeClient(cookie, id, { ...acme, paymentTermDays: 1.5 }), {
      paymentTermDays: "Enter a payment term in whole days, from 0 to 365.",
    });
  });

  it("does not change a client of another workspace", async () => {
    const theirs = await signUp();
    const { id } = (await (await addClient(theirs, acme)).json()) as { id: string };

    const response = await changeClient(await signUp(), id, { ...acme, name: "Taken" });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "There is no such client." });
    expect(await (await api.request("/v1/clients", { headers: { cookie: theirs } })).json()).toMatchObject({
      clients: [{ name: "Acme" }],
    });
  });

  it("refuses a client without a name, with a message for that field", async () => {
    const response = await addClient(await signUp(), { ...acme, name: "" });

    await expectInvalidInput(response, { name: "A client needs a name." });
  });

  it("refuses a request without a country, with a message for that field", async () => {
    const response = await addClient(await signUp(), { ...acme, country: undefined });

    await expectInvalidInput(response, { country: expect.any(String) });
  });

  it("does not show the clients of another workspace", async () => {
    await addClient(await signUp(), acme);

    const response = await api.request("/v1/clients", { headers: { cookie: await signUp() } });

    expect(await response.json()).toEqual({ clients: [] });
  });

  it("refuses a visitor without a session", async () => {
    expect((await api.request("/v1/clients")).status).toBe(401);
    expect((await addClient("", acme)).status).toBe(401);
    expect((await changeClient("", randomUUID(), acme)).status).toBe(401);
  });
});
