import { describe, expect, it } from "vitest";
import { api, get, post, signUp } from "./api";
import { connect } from "./mcp-client";

const timeZone = "UTC";

async function withPrompt({ typesPrompts = true, place = { kind: "repository", id: "acme/portal", name: "acme/portal" }, branch = "repair-login" as string | null } = {}) {
  const { cookie } = await signUp();
  const { token } = (await (await post("/v1/profile/machines", { name: "Laptop", typesPrompts }, cookie)).json()) as { token: string };
  const at = new Date().toISOString();
  const reported = await api.request("/v1/agent-events", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ agent: "Claude Code", sessionId: "session-1", kind: "prompt", at, place, branch }),
  });
  expect(reported.status).toBe(204);
  return { cookie, at, day: { date: at.slice(0, 10), timeZone } };
}

function pathOf({ date }: { date: string }) {
  return `/v1/activity-suggestions?date=${date}&timeZone=${timeZone}`;
}

describe("suggestions from prompts without GitHub or Linear", () => {
  it("are listed by the REST API with the agent, the place and the branch", async () => {
    const { cookie, at, day } = await withPrompt();

    const response = await get(pathOf(day), { cookie });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      suggestions: [
        {
          id: expect.any(String),
          kind: "moment_question",
          date: day.date,
          note: "repair-login",
          projectId: null,
          taskId: null,
          places: [{ kind: "repository", id: "acme/portal", name: "acme/portal" }],
          moments: [{ at, time: at.slice(11, 16), kind: "prompt", source: "agent", agent: "Claude Code", place: "acme/portal", title: "repair-login", url: null, madeWithAgent: false }],
        },
      ],
      sessionMoments: [],
      unavailableSources: [],
    });
  });

  it("can be kept from a folder, which is listed and suggested again", async () => {
    const notes = { kind: "folder", id: "notes", name: "notes" };
    const { cookie, day } = await withPrompt({ place: notes, branch: null });
    const listed = async () => ((await (await get(pathOf(day), { cookie })).json()) as { suggestions: { id: string }[] }).suggestions;
    const [question] = await listed();

    const never = await post(`/v1/activity-suggestions/${question!.id}/never-suggest`, { ...day, place: { kind: notes.kind, id: notes.id } }, cookie);

    expect(never.status).toBe(204);
    expect(await listed()).toEqual([]);
    expect(await (await get("/v1/profile/never-suggested-places", { cookie })).json()).toEqual({ places: [notes] });
    expect((await api.request("/v1/profile/never-suggested-places/folder/notes", { method: "DELETE", headers: { cookie } })).status).toBe(204);
    expect(await listed()).toHaveLength(1);
  });

  it("are listed over MCP, with the branch when there is one", async () => {
    const [onBranch, inFolder] = [await withPrompt(), await withPrompt({ place: { kind: "folder", id: "notes", name: "notes" }, branch: null })];

    for (const [{ cookie, at, day }, line] of [
      [onBranch, "prompt in acme/portal from Claude Code: repair-login"],
      [inFolder, "prompt in notes from Claude Code"],
    ] as const) {
      const { client } = await connect(cookie, "read_only", api);
      const result = await client.callTool({ name: "list_activity_suggestions", arguments: day });
      expect(result.isError).toBeFalsy();
      expect((result.content as { text: string }[])[0]!.text.split("\n").at(-1)).toBe(`- ${at.slice(11, 16)}, ${line}`);
      await client.close();
    }
  });

  it("are none on a machine where the user does not type the prompts: nothing is connected", async () => {
    const { cookie, day } = await withPrompt({ typesPrompts: false });

    expect((await get(pathOf(day), { cookie })).status).toBe(409);
  });
});
