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
    signUp: "open",
    checkVat: async () => ({ outcome: "unavailable" }),
  });
});

async function signUp() {
  const response = await api.request("/v1/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" }),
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

const today = () => new Date().toISOString().slice(0, 10);

describe("/v1/projects", () => {
  it("adds a project, lists it with its client and gives it a new rate", async () => {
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
      billingMode: "project",
      hourlyRate: rate(9550),
      rates: [{ hourlyRate: rate(9550), startsOn: today() }],
      taskRates: [],
      memberRates: [],
      tasks: [],
    });

    const changed = await send(cookie, "POST", `/v1/projects/${project.id}/rates`, {
      hourlyRate: rate(8000),
      startsOn: "2026-01-01",
    });

    expect(changed.status).toBe(201);
    const withHistory = {
      ...project,
      rates: [
        { hourlyRate: rate(9550), startsOn: today() },
        { hourlyRate: rate(8000), startsOn: "2026-01-01" },
      ],
    };
    expect(await changed.json()).toEqual(withHistory);
    const listed = await api.request("/v1/projects", { headers: { cookie } });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ projects: [withHistory] });
  });

  it("starts a new project's first rate on the date the client sends as today", async () => {
    const cookie = await signUp();
    const client = await addClient(cookie);

    const added = await send(cookie, "POST", "/v1/projects", {
      clientId: client.id,
      name: "Website",
      hourlyRate: rate(9550),
      startsOn: "2026-12-10",
    });

    expect(await added.json()).toMatchObject({ rates: [{ hourlyRate: rate(9550), startsOn: "2026-12-10" }] });
  });

  it("starts a new rate today when no start date is given", async () => {
    const cookie = await signUp();
    const client = await addClient(cookie);
    const project = (await (
      await send(cookie, "POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: rate(9550) })
    ).json()) as { id: string };

    const changed = await send(cookie, "POST", `/v1/projects/${project.id}/rates`, { hourlyRate: rate(11000) });

    expect(await changed.json()).toMatchObject({
      hourlyRate: rate(11000),
      rates: [{ hourlyRate: rate(11000), startsOn: today() }],
    });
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

  it("refuses a negative rate and an invalid start date with a message for each field", async () => {
    const cookie = await signUp();
    const client = await addClient(cookie);
    const project = (await (
      await send(cookie, "POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: rate(9550) })
    ).json()) as { id: string };

    const response = await send(cookie, "POST", `/v1/projects/${project.id}/rates`, {
      hourlyRate: rate(-1),
      startsOn: "2026-13-01",
    });

    await expectInvalidInput(response, {
      hourlyRate: "An hourly rate cannot be negative.",
      startsOn: "A rate needs a start date, such as 2026-12-04.",
    });
  });

  it("bills a project by person and back at the project rate, and refuses a mode that does not exist", async () => {
    const cookie = await signUp();
    const client = await addClient(cookie);
    const project = (await (
      await send(cookie, "POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: rate(9550) })
    ).json()) as { id: string };

    const byPerson = await send(cookie, "PUT", `/v1/projects/${project.id}/billing-mode`, { billingMode: "person" });

    expect(byPerson.status).toBe(200);
    expect(await byPerson.json()).toMatchObject({ id: project.id, billingMode: "person" });
    const listed = (await (await api.request("/v1/projects", { headers: { cookie } })).json()) as { projects: unknown[] };
    expect(listed.projects).toMatchObject([{ billingMode: "person" }]);
    const back = await send(cookie, "PUT", `/v1/projects/${project.id}/billing-mode`, { billingMode: "project" });
    expect(await back.json()).toMatchObject({ billingMode: "project" });
    await expectInvalidInput(await send(cookie, "PUT", `/v1/projects/${project.id}/billing-mode`, { billingMode: "task" }), {
      billingMode: "Choose to bill at the project rate or by person.",
    });
  });

  it("gives a person a rate on a project billing by person, and refuses it on a project billing at the project rate", async () => {
    const cookie = await signUp();
    const me = (await (await api.request("/v1/session", { headers: { cookie } })).json()) as { user: { id: string } };
    const client = await addClient(cookie);
    const project = (await (
      await send(cookie, "POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: rate(9550) })
    ).json()) as { id: string };
    const path = `/v1/projects/${project.id}/members/${me.user.id}/rates`;

    await expectInvalidInput(await send(cookie, "POST", path, { hourlyRate: rate(15000), startsOn: "2026-03-01" }), {
      billingMode: "A rate per person is set on a project billing by person.",
    });
    await send(cookie, "PUT", `/v1/projects/${project.id}/billing-mode`, { billingMode: "person" });
    const added = await send(cookie, "POST", path, { hourlyRate: rate(15000), startsOn: "2026-03-01" });

    expect(added.status).toBe(201);
    expect(await added.json()).toMatchObject({
      id: project.id,
      memberRates: [{ person: { id: me.user.id }, hourlyRate: rate(15000), startsOn: "2026-03-01" }],
    });
    const unknown = await send(cookie, "POST", `/v1/projects/${project.id}/members/${randomUUID()}/rates`, { hourlyRate: rate(1) });
    expect(unknown.status).toBe(404);
  });

  it("neither shows nor changes the projects of another workspace", async () => {
    const theirs = await signUp();
    const client = await addClient(theirs);
    const project = (await (
      await send(theirs, "POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: rate(9550) })
    ).json()) as { id: string };
    const ours = await signUp();

    const listed = await api.request("/v1/projects", { headers: { cookie: ours } });
    const changed = await send(ours, "POST", `/v1/projects/${project.id}/rates`, { hourlyRate: rate(1) });

    expect(await listed.json()).toEqual({ projects: [] });
    expect(changed.status).toBe(404);
    expect(await changed.json()).toEqual({ error: "There is no such project." });
  });

  it("refuses a visitor without a session", async () => {
    expect((await api.request("/v1/projects")).status).toBe(401);
    expect((await send("", "POST", "/v1/projects", {})).status).toBe(401);
    expect((await send("", "POST", `/v1/projects/${randomUUID()}/rates`, { hourlyRate: rate(1) })).status).toBe(401);
  });
});
