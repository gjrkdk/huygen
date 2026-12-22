import { describe, expect, it } from "vitest";
import { api, expectInvalidInput, get, joined, post, send, signUp } from "./api";

const place = { kind: "repository", id: "acme/portal", name: "acme/portal" };
const timeZone = "Europe/Amsterdam";

interface Day {
  date: string;
  minutes: number;
  sideBySide: boolean;
  sessions: { id: string }[];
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
          { id: expect.any(String), agent: "Claude Code", machine: { id: machine.id, name: "Laptop" }, minutes: 0, ...stretch, stretches: [{ ...stretch, place, branch: "main" }] },
        ],
      },
    ]);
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
    expect(await listed(member.cookie)).toHaveLength(1);
  });

  it("need a signed in user, a date and a time zone", async () => {
    const { cookie } = await signUp();

    expect((await get(`/v1/agent-sessions?date=${today()}&timeZone=${timeZone}`)).status).toBe(401);
    await expectInvalidInput(await get("/v1/agent-sessions?date=today&timeZone=Mars", { cookie }), { date: expect.any(String), timeZone: expect.any(String) });
  });
});
