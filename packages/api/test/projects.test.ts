import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, inject, it } from "vitest";
import { createApi, type Api } from "../src/index";
import { expectInvalidInput } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

let api: Api;

beforeAll(() => {
  api = createApi({
    databaseUrl: inject("databaseUrl"),
    authSecret: "a-test-secret-that-is-long-enough-for-better-auth",
  });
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

function send(cookie: string, method: string, path: string, body: unknown) {
  return api.request(path, {
    method,
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}

async function addClient(cookie: string) {
  return (await (await send(cookie, "POST", "/v1/clients", acme)).json()) as { id: string };
}

const rate = (amount: number) => ({ amount, currency: "EUR" });

describe("/v1/projects", () => {
  it("adds a project, lists it with its client and changes its rate", async () => {
    const cookie = await signUp();
    const client = await addClient(cookie);

    const added = await send(cookie, "POST", "/v1/projects", {
      clientId: client.id,
      name: "Website",
      hourlyRate: rate(9550),
      tasks: [],
    });

    expect(added.status).toBe(201);
    const project = (await added.json()) as { id: string };
    expect(project).toEqual({
      id: expect.any(String),
      name: "Website",
      client: { id: client.id, name: "Acme" },
      hourlyRate: rate(9550),
      tasks: [],
    });

    const changed = await send(cookie, "PATCH", `/v1/projects/${project.id}`, { hourlyRate: rate(11000) });

    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ ...project, hourlyRate: rate(11000) });
    const listed = await api.request("/v1/projects", { headers: { cookie } });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ projects: [{ ...project, hourlyRate: rate(11000) }] });
  });

  it.each([
    [{ name: "" }, { name: "A project needs a name." }],
    [{ clientId: "" }, { clientId: "A project needs a client." }],
    [{ hourlyRate: rate(-1) }, { hourlyRate: "An hourly rate cannot be negative." }],
    [{ hourlyRate: { amount: "95.50", currency: "EUR" } }, { hourlyRate: expect.any(String) }],
  ])("refuses the project %j with a message for that field", async (change, fields) => {
    const cookie = await signUp();
    const client = await addClient(cookie);

    const response = await send(cookie, "POST", "/v1/projects", {
      clientId: client.id,
      name: "Website",
      hourlyRate: rate(9550),
      ...change,
    });

    await expectInvalidInput(response, fields);
  });

  it("refuses a negative rate change with a message for that field", async () => {
    const cookie = await signUp();
    const client = await addClient(cookie);
    const project = (await (
      await send(cookie, "POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: rate(9550) })
    ).json()) as { id: string };

    const response = await send(cookie, "PATCH", `/v1/projects/${project.id}`, { hourlyRate: rate(-1) });

    await expectInvalidInput(response, { hourlyRate: "An hourly rate cannot be negative." });
  });

  it("neither shows nor changes the projects of another workspace", async () => {
    const theirs = await signUp();
    const client = await addClient(theirs);
    const project = (await (
      await send(theirs, "POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: rate(9550) })
    ).json()) as { id: string };
    const ours = await signUp();

    const listed = await api.request("/v1/projects", { headers: { cookie: ours } });
    const changed = await send(ours, "PATCH", `/v1/projects/${project.id}`, { hourlyRate: rate(1) });

    expect(await listed.json()).toEqual({ projects: [] });
    expect(changed.status).toBe(404);
    expect(await changed.json()).toEqual({ error: "There is no such project." });
  });

  it("refuses a visitor without a session", async () => {
    expect((await api.request("/v1/projects")).status).toBe(401);
    expect((await send("", "POST", "/v1/projects", {})).status).toBe(401);
    expect((await send("", "PATCH", `/v1/projects/${randomUUID()}`, { hourlyRate: rate(1) })).status).toBe(401);
  });
});
