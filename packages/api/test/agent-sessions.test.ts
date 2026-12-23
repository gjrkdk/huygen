import { describe, expect, it } from "vitest";
import { api, expectInvalidInput, get, joined, post, send, signUp } from "./api";

const place = { kind: "repository", id: "acme/portal", name: "acme/portal" };
const timeZone = "Europe/Amsterdam";

interface Day {
  date: string;
  minutes: number;
  sideBySide: boolean;
  sessions: { id: string; places: unknown[]; booking: unknown }[];
}

function today() {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
}

async function reportedSession(cookie: string) {
  const { machine, token } = (await (await post("/v1/profile/machines", { name: "Laptop", typesPrompts: true }, cookie)).json()) as { machine: { id: string }; token: string };
  const at = new Date().toISOString();
  const response = await api.request("/v1/agent-events", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ agent: "Claude Code", sessionId: "session/1", kind: "prompt", at, place, branch: "main" }),
  });
  expect(response.status).toBe(204);
  return { at, machine };
}

async function addProject(cookie: string) {
  const created = async (path: string, body: unknown) => ((await (await post(path, body, cookie)).json()) as { id: string }).id;
  const clientId = await created("/v1/clients", { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  return created("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } });
}

async function listed(cookie: string) {
  const response = await get(`/v1/agent-sessions?date=${today()}&timeZone=${timeZone}`, { cookie });
  expect(response.status).toBe(200);
  return ((await response.json()) as { days: Day[] }).days;
}

describe("the agent sessions of a user", () => {
  it("are listed per day with their work stretches and agent time", async () => {
    const { cookie } = await signUp();
    const { at, machine } = await reportedSession(cookie);
    const time = expect.stringMatching(/^\d\d:\d\d$/);
    const stretch = { start: time, end: time, startsAt: at, endsAt: at, prompts: 1, endedWithoutStop: true };

    expect(await listed(cookie)).toEqual([
      {
        date: expect.any(String),
        minutes: 0,
        sideBySide: false,
        sessions: [
          { id: expect.any(String), agent: "Claude Code", machine: { id: machine.id, name: "Laptop" }, minutes: 0, ...stretch, places: [{ ...place, projectId: null, taskId: null }], stretches: [{ ...stretch, place, branch: "main" }], booking: null },
        ],
      },
    ]);
  });

  it("take a project for their place and are left out while it is never suggested", async () => {
    const { cookie } = await signUp();
    await reportedSession(cookie);
    const projectId = await addProject(cookie);
    const { id } = (await listed(cookie))[0]!.sessions[0]!;
    const path = `/v1/agent-sessions/${id}`;
    const placeKey = { kind: place.kind, id: place.id };

    await expectInvalidInput(await send("PUT", `${path}/project`, { place: placeKey, projectId: "" }, cookie), { projectId: "Choose a project." });
    await expectInvalidInput(await post(`${path}/never-suggest`, { place: { ...placeKey, kind: "folder" } }, cookie), { place: "Choose a place of this session." });
    expect((await send("PUT", `${path}/project`, { place: placeKey, projectId }, cookie)).status).toBe(204);
    expect((await listed(cookie))[0]!.sessions[0]!.places).toEqual([{ ...place, projectId, taskId: null }]);

    expect((await post(`${path}/never-suggest`, { place: placeKey }, cookie)).status).toBe(204);
    expect(await listed(cookie)).toEqual([]);
    expect(await (await get("/v1/profile/never-suggested-places", { cookie })).json()).toEqual({ places: [place] });

    expect((await send("DELETE", `/v1/profile/never-suggested-places/repository/${encodeURIComponent(place.id)}`, undefined, cookie)).status).toBe(204);
    expect((await listed(cookie))[0]!.sessions[0]!.places).toEqual([{ ...place, projectId: null, taskId: null }]);
  });

  it("are booked as an hour of the user, as proposed or with changes, once while the hour exists", async () => {
    const { cookie } = await signUp();
    await reportedSession(cookie);
    const projectId = await addProject(cookie);
    const { date, sessions } = (await listed(cookie))[0]!;
    const path = `/v1/agent-sessions/${sessions[0]!.id}`;
    const day = { date, timeZone };
    const proposedHour = (changes = "") => get(`${path}/proposed-hour?date=${date}&timeZone=${timeZone}${changes}`, { cookie });

    expect(await (await proposedHour()).json()).toMatchObject({ date, minutes: 5, projectId: null, taskId: null, note: null, overlaps: [], startsAt: expect.stringMatching(/Z$/) });
    await expectInvalidInput(await post(`${path}/book`, day, cookie), { projectId: expect.any(String) });
    await expectInvalidInput(await proposedHour("&start=10:00&end=09:00"), { end: expect.any(String) });

    const booking = await post(`${path}/book`, { ...day, projectId, start: "09:00", end: "10:30", note: "Login" }, cookie);
    expect(booking.status).toBe(201);
    const timeEntry = (await booking.json()) as { id: string };
    expect(timeEntry).toMatchObject({ date, durationMinutes: 90, note: "Login", source: "agent", sourceApp: null });
    expect((await listed(cookie))[0]!.sessions[0]!.booking).toEqual({ timeEntry });
    expect((await post(`${path}/book`, { ...day, projectId }, cookie)).status).toBe(409);
    expect((await proposedHour()).status).toBe(409);

    expect((await send("DELETE", `/v1/time-entries/${timeEntry.id}`, undefined, cookie)).status).toBe(204);
    expect((await post(`${path}/book`, { ...day, projectId }, cookie)).status).toBe(201);
  });

  it("are deleted with everything reported of them", async () => {
    const { cookie } = await signUp();
    await reportedSession(cookie);
    const path = `/v1/agent-sessions/${(await listed(cookie))[0]!.sessions[0]!.id}`;

    expect((await send("DELETE", path, undefined, cookie)).status).toBe(204);

    expect(await listed(cookie)).toEqual([]);
    expect((await send("DELETE", path, undefined, cookie)).status).toBe(404);
  });

  it("are out of reach of everyone else, the owner of the workspace included", async () => {
    const owner = await signUp();
    const member = await joined(owner.cookie, "member");
    await reportedSession(member.cookie);
    const { id } = (await listed(member.cookie))[0]!.sessions[0]!;

    expect(await listed(owner.cookie)).toEqual([]);
    expect((await send("DELETE", `/v1/agent-sessions/${id}`, undefined, owner.cookie)).status).toBe(404);
    expect((await post(`/v1/agent-sessions/${id}/never-suggest`, { place }, owner.cookie)).status).toBe(404);
    expect((await get(`/v1/agent-sessions/${id}/proposed-hour?date=${today()}&timeZone=${timeZone}`, { cookie: owner.cookie })).status).toBe(404);
    expect((await post(`/v1/agent-sessions/${id}/book`, { date: today(), timeZone }, owner.cookie)).status).toBe(404);
    expect((await send("PUT", `/v1/agent-sessions/${id}/project`, { place, projectId: await addProject(owner.cookie) }, owner.cookie)).status).toBe(404);
    expect(await listed(member.cookie)).toHaveLength(1);
  });

  it("need a signed in user, a date and a time zone", async () => {
    const { cookie } = await signUp();

    expect((await get(`/v1/agent-sessions?date=${today()}&timeZone=${timeZone}`)).status).toBe(401);
    await expectInvalidInput(await get("/v1/agent-sessions?date=today&timeZone=Mars", { cookie }), { date: expect.any(String), timeZone: expect.any(String) });
  });
});

describe("agent time", () => {
  const thisDay = () => `from=${today()}&to=${today()}&timeZone=${timeZone}`;

  async function agentTimeOf(cookie: string, query = "") {
    const response = await get(`/v1/agent-time?${thisDay()}${query}`, { cookie });
    expect(response.status).toBe(200);
    return ((await response.json()) as { agentTime: unknown[] }).agentTime;
  }

  it("shows a member on a project to the owner, and the time without a project to the member alone", async () => {
    const owner = await signUp();
    const member = await joined(owner.cookie, "member");
    await reportedSession(member.cookie);
    const projectId = await addProject(owner.cookie);
    const person = { id: member.session.user.id, name: "Grace Hopper" };

    expect(await agentTimeOf(member.cookie)).toEqual([{ person, project: null, minutes: 0 }]);
    expect(await agentTimeOf(owner.cookie)).toEqual([]);

    const { id } = (await listed(member.cookie))[0]!.sessions[0]!;
    expect((await send("PUT", `/v1/agent-sessions/${id}/project`, { place, projectId }, member.cookie)).status).toBe(204);

    const onProject = [{ person, project: { id: projectId, name: "Website", client: { id: expect.any(String), name: "Acme" } }, minutes: 0 }];
    expect(await agentTimeOf(member.cookie)).toEqual(onProject);
    expect(await agentTimeOf(owner.cookie)).toEqual(onProject);
    expect(await agentTimeOf(owner.cookie, `&personId=${person.id}`)).toEqual(onProject);
  });

  it("needs a signed in user, a period and a time zone, and of others the owner or an admin", async () => {
    const owner = await signUp();
    const member = await joined(owner.cookie, "member");

    expect((await get(`/v1/agent-time?${thisDay()}`)).status).toBe(401);
    expect((await get(`/v1/agent-time?${thisDay()}&personId=${owner.session.user.id}`, { cookie: member.cookie })).status).toBe(403);
    await expectInvalidInput(await get("/v1/agent-time?from=today&to=&timeZone=Mars", { cookie: owner.cookie }), { from: expect.any(String), to: expect.any(String), timeZone: expect.any(String) });
  });
});
