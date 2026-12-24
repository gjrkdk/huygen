import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { get, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

let cookie: string;
let clientId: string;
let projectId: string;

async function added(path: string, body: unknown) {
  const response = await send("POST", path, body, cookie);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

beforeEach(async () => {
  ({ cookie } = await signUp());
  clientId = await added("/v1/clients", acme);
  projectId = await added("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } });
});

const remove = (path: string, session = cookie) => send("DELETE", path, undefined, session);

describe("DELETE /v1/projects/{id} and DELETE /v1/clients/{id}", () => {
  it("delete an unused project and then its client", async () => {
    expect((await remove(`/v1/projects/${projectId}`)).status).toBe(204);
    expect((await remove(`/v1/clients/${clientId}`)).status).toBe(204);

    expect(await (await get("/v1/projects", { cookie })).json()).toEqual({ projects: [] });
    expect(await (await get("/v1/clients", { cookie })).json()).toMatchObject({ clients: [] });
  });

  it("answer 409 with what is in the way", async () => {
    await added("/v1/time-entries", { projectId, date: "2026-12-04", duration: "1" });

    const project = await remove(`/v1/projects/${projectId}`);
    const client = await remove(`/v1/clients/${clientId}`);

    expect(project.status).toBe(409);
    expect(await project.json()).toEqual({ error: "This project has time entries or a running timer, so it cannot be deleted." });
    expect(client.status).toBe(409);
    expect(await client.json()).toEqual({ error: "This client has projects, so it cannot be deleted." });
  });

  it("answer 404 for one that does not exist or belongs to another workspace", async () => {
    const stranger = (await signUp()).cookie;

    for (const id of [projectId, randomUUID(), "not-a-uuid"]) {
      const response = await remove(`/v1/projects/${id}`, stranger);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "There is no such project." });
    }
    for (const id of [clientId, randomUUID(), "not-a-uuid"]) {
      const response = await remove(`/v1/clients/${id}`, stranger);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "There is no such client." });
    }
  });

  it("answer 401 without a session", async () => {
    expect((await remove(`/v1/projects/${projectId}`, "")).status).toBe(401);
    expect((await remove(`/v1/clients/${clientId}`, "")).status).toBe(401);
  });
});
