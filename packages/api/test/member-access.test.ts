import { beforeAll, describe, expect, it } from "vitest";
import { get, joined, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

let ownerCookie: string;
let memberCookie: string;
let clientId: string;
let projectId: string;
let taskId: string;

async function created(path: string, body: unknown) {
  const response = await send("POST", path, body, ownerCookie);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function json(response: Response) {
  return (await response.json()) as Record<string, unknown>;
}

beforeAll(async () => {
  ownerCookie = (await signUp()).cookie;
  memberCookie = (await joined(ownerCookie, "member")).cookie;
  clientId = await created("/v1/clients", acme);
  projectId = await created("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } });
  taskId = await created("/v1/tasks", { name: "Design", billable: true });
  expect((await send("PUT", `/v1/projects/${projectId}/tasks`, { taskIds: [taskId] }, ownerCookie)).status).toBe(200);
});

describe("a member's token", () => {
  it("reads the clients by name only", async () => {
    const response = await get("/v1/clients", { cookie: memberCookie });

    expect(response.status).toBe(200);
    expect((await json(response)).clients).toEqual([{ id: clientId, name: "Acme" }]);
  });

  it("reads the projects and tasks without rates", async () => {
    const projects = await get("/v1/projects", { cookie: memberCookie });
    const tasks = await get("/v1/tasks", { cookie: memberCookie });

    expect((await json(projects)).projects).toEqual([
      {
        id: projectId,
        name: "Website",
        client: { id: clientId, name: "Acme" },
        tasks: [{ id: taskId, name: "Design", billable: true, archived: false }],
      },
    ]);
    expect((await json(tasks)).tasks).toEqual([{ id: taskId, name: "Design", billable: true, archived: false }]);
  });

  it("logs time and reads it in the list and the week without a rate", async () => {
    const logged = await send("POST", "/v1/time-entries", { projectId, date: "2026-12-14", duration: "1:30" }, memberCookie);
    const list = await get("/v1/time-entries", { cookie: memberCookie });
    const week = await get("/v1/time-entries/week?date=2026-12-14", { cookie: memberCookie });

    expect(logged.status).toBe(201);
    const entry = await json(logged);
    expect(entry).toMatchObject({ durationMinutes: 90, project: { id: projectId } });
    expect(entry).not.toHaveProperty("hourlyRate");
    expect(await list.text()).not.toContain("9550");
    expect(await week.text()).not.toContain("9550");
  });

  it("uses its own timer, which shows no rate", async () => {
    const started = await send("POST", "/v1/timer", { projectId, date: "2026-12-15" }, memberCookie);
    const timer = await get("/v1/timer", { cookie: memberCookie });
    const ownersTimer = await get("/v1/timer", { cookie: ownerCookie });

    expect(started.status).toBe(201);
    expect(await json(started)).not.toHaveProperty("hourlyRate");
    expect((await json(timer)).timer).not.toHaveProperty("hourlyRate");
    expect((await json(ownersTimer)).timer).toBeNull();
    expect((await send("POST", "/v1/timer/stop", {}, memberCookie)).status).toBe(200);
  });

  it("cannot change or delete the time of someone else", async () => {
    const ownersEntry = await created("/v1/time-entries", { projectId, date: "2026-12-14", duration: "2:00" });

    const changed = await send("PUT", `/v1/time-entries/${ownersEntry}`, { projectId, date: "2026-12-14", duration: "0:15" }, memberCookie);
    const deleted = await send("DELETE", `/v1/time-entries/${ownersEntry}`, undefined, memberCookie);

    expect(changed.status).toBe(404);
    expect(deleted.status).toBe(404);
  });

  it.each([
    ["POST", "/v1/clients", "Only the owner and admins add or change clients.", () => acme],
    ["PUT", "/v1/clients/{client}", "Only the owner and admins add or change clients.", () => acme],
    ["POST", "/v1/clients/{client}/vat-check", "Only the owner and admins add or change clients.", () => ({})],
    ["GET", "/v1/clients/{client}/currency-change", "Only the owner and admins add or change clients.", () => undefined],
    ["POST", "/v1/projects", "Only the owner and admins add or change projects and their rates.", () => ({ clientId, name: "Intranet", hourlyRate: { amount: 9550, currency: "EUR" } })],
    ["POST", "/v1/projects/{project}/rates", "Only the owner and admins add or change projects and their rates.", () => ({ hourlyRate: { amount: 10000, currency: "EUR" } })],
    ["POST", "/v1/projects/{project}/tasks/{task}/rates", "Only the owner and admins add or change projects and their rates.", () => ({ hourlyRate: { amount: 12000, currency: "EUR" } })],
    ["PUT", "/v1/projects/{project}/tasks", "Only the owner and admins add or change projects and their rates.", () => ({ taskIds: [] })],
    ["DELETE", "/v1/clients/{client}", "Only the owner and admins add or change clients.", () => undefined],
    ["DELETE", "/v1/projects/{project}", "Only the owner and admins add or change projects and their rates.", () => undefined],
    ["POST", "/v1/tasks", "Only the owner and admins add or change tasks.", () => ({ name: "Research", billable: true })],
    ["PATCH", "/v1/tasks/{task}", "Only the owner and admins add or change tasks.", () => ({ name: "Visual design" })],
    ["POST", "/v1/tasks/{task}/archive", "Only the owner and admins add or change tasks.", () => ({})],
    ["POST", "/v1/tasks/{task}/unarchive", "Only the owner and admins add or change tasks.", () => ({})],
    ["DELETE", "/v1/tasks/{task}", "Only the owner and admins add or change tasks.", () => undefined],
  ])("is refused on %s %s with the use case's message", async (method, template, message, body) => {
    const path = template.replace("{client}", clientId).replace("{project}", projectId).replace("{task}", taskId);

    const response = method === "GET" ? await get(path, { cookie: memberCookie }) : await send(method, path, body(), memberCookie);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: message });
  });
});
