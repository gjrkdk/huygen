import { activityMoment } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { createApi } from "../src/index";
import { api, get, post, sharedDatabaseOptions, signUp } from "./api";
import { connect } from "./mcp-client";

const place = { kind: "repository", id: "acme/portal", name: "acme/portal" };

async function withCommentDuringSession() {
  const { cookie } = await signUp();
  const { token } = (await (await post("/v1/profile/machines", { name: "Server", typesPrompts: false }, cookie)).json()) as { token: string };
  const at = new Date().toISOString();
  const reported = await api.request("/v1/agent-events", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ agent: "Claude Code", sessionId: "one", kind: "prompt", at, place, branch: "main" }),
  });
  expect(reported.status).toBe(204);
  const day = { date: at.slice(0, 10), timeZone: "UTC" };
  const { days } = (await (await get(`/v1/agent-sessions?date=${day.date}&timeZone=UTC`, { cookie })).json()) as { days: { sessions: { id: string }[] }[] };
  const url = "https://github.com/acme/portal/issues/7";
  const comment = activityMoment({ at, kind: "comment", title: "Login fails", url });
  const withGitHub = createApi({ ...sharedDatabaseOptions, activity: { momentsOf: async () => ({ moments: [comment], unavailableSources: [] }) } });
  const time = at.slice(11, 16);
  const moment = { at, time, kind: "comment", source: "github", agent: null, place: "acme/portal", title: "Login fails", url, madeWithAgent: false };
  const answer = { suggestions: [], sessionMoments: [{ sessionId: days[0]!.sessions[0]!.id, date: day.date, moments: [moment] }], unavailableSources: [] };
  return { cookie, day, time, withGitHub, answer };
}

describe("what happened at GitHub while an agent session worked in the repository", () => {
  it("is listed under the session by the REST API, and is no suggestion", async () => {
    const { cookie, day, withGitHub, answer } = await withCommentDuringSession();

    const response = await withGitHub.request(`/v1/activity-suggestions?date=${day.date}&timeZone=UTC`, { headers: { cookie } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(answer);
  });

  it("is listed under the session over MCP", async () => {
    const { cookie, day, time, withGitHub, answer } = await withCommentDuringSession();
    const { client } = await connect(cookie, "read_only", withGitHub);

    const result = await client.callTool({ name: "list_activity_suggestions", arguments: day });

    expect(result.structuredContent).toEqual(answer);
    const lines = (result.content as { text: string }[])[0]!.text.split("\n");
    expect(lines.slice(1)).toEqual([
      expect.stringContaining(`at GitHub while an agent worked there, not suggested as the user's own work (agent session ${answer.sessionMoments[0]!.sessionId})`),
      `- ${time}, comment in acme/portal on GitHub: Login fails`,
    ]);
    await client.close();
  });
});
