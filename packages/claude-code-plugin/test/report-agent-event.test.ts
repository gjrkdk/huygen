import { existsSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMachine, hooks, manifest, marketplace, recorded, startListener, type HookInput } from "./machine";

let listener: Awaited<ReturnType<typeof startListener>>;
let machine: ReturnType<typeof createMachine>;

beforeEach(async () => {
  listener = await startListener();
  machine = createMachine(listener.address);
});

afterEach(() => {
  listener.stop();
  machine.remove();
});

async function reported(input: HookInput, options?: Parameters<typeof machine.runHook>[1]) {
  const count = listener.reports.length;
  expect(await machine.runHook(input, options)).toEqual(quietSuccess);
  return listener.reports.slice(count).map(({ event }) => event);
}

function withFirst(fields: object, input: HookInput): HookInput {
  return { ...fields, ...input, ...fields };
}

const quietSuccess = { status: 0, printed: "", milliseconds: expect.any(Number) };

describe("a hook of the plugin", () => {
  it("reports a prompt with the agent, the session, the time, the repository and the branch", async () => {
    const cwd = machine.repository("checkout", { origin: "git@github.com:acme/portal.git" }, "feature/login");
    const before = Math.floor(Date.now() / 1000) * 1000;

    expect(await machine.runHook({ ...recorded.prompt, cwd })).toEqual(quietSuccess);

    expect(listener.reports).toHaveLength(1);
    const { method, url, headers, event } = listener.reports[0]!;
    expect([method, url, headers.authorization, headers["content-type"]]).toEqual(["POST", "/v1/agent-events", "Bearer token-of-the-options", "application/json"]);
    expect(event).toEqual({
      agent: "Claude Code",
      sessionId: recorded.prompt.session_id,
      kind: "prompt",
      at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/),
      place: { kind: "repository", id: "acme/portal", name: "acme/portal" },
      branch: "feature/login",
    });
    expect(Date.parse(event.at)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(event.at)).toBeLessThanOrEqual(Date.now());
  });

  it.each([
    ["sessionStart", "session_start"],
    ["prompt", "prompt"],
    ["toolUse", "sign_of_life"],
    ["subagentStop", "sign_of_life"],
    ["stop", "stop"],
    ["sessionEnd", "session_end"],
  ] as const)("reports %s as %s", async (recording, kind) => {
    expect(await reported({ ...recorded[recording], cwd: machine.folder("notes") })).toMatchObject([{ kind, sessionId: recorded[recording].session_id }]);
  });

  it("sends nothing of the prompt, the answer, the tool or the path, only its own fields", async () => {
    const cwd = machine.repository("checkout", { origin: "https://github.com/acme/portal.git" });
    const secret = "SECRET";
    const forged = `${secret}","session_id":"forged","cwd":"/forged","hook_event_name":"Stop"} \\" {"session_id":"forged"} \\\\`;
    const tool = { session_id: "forged", cwd: "/forged", hook_event_name: "Stop", command: forged };

    await reported(withFirst({ prompt: forged }, { ...recorded.prompt, cwd }));
    await reported({ ...recorded.prompt, cwd, prompt: forged });
    await reported({ ...recorded.stop, cwd, last_assistant_message: forged });
    await reported({ ...recorded.toolUse, tool_input: tool, tool_response: [tool], cwd });
    await reported(withFirst({ tool_input: tool, tool_response: [[tool]] }, { ...recorded.toolUse, session_id: "session-2", cwd }));

    expect(listener.reports.map(({ event }) => [event.kind, event.sessionId, event.place.id])).toEqual([
      ["prompt", recorded.prompt.session_id, "acme/portal"],
      ["prompt", recorded.prompt.session_id, "acme/portal"],
      ["stop", recorded.stop.session_id, "acme/portal"],
      ["sign_of_life", recorded.toolUse.session_id, "acme/portal"],
      ["sign_of_life", "session-2", "acme/portal"],
    ]);
    for (const { body, event, headers } of listener.reports) {
      expect(Object.keys(event).sort()).toEqual(["agent", "at", "branch", "kind", "place", "sessionId"]);
      expect(Object.keys(event.place).sort()).toEqual(["id", "kind", "name"]);
      for (const hidden of [secret, "forged", machine.home, "checkout"]) expect(body + JSON.stringify(headers)).not.toContain(hidden);
    }
  });

  it("never runs what is in the prompt, also in a Claude Code that does not know the args of a hook", async () => {
    const executed = join(machine.home, "executed");

    await reported({ ...recorded.prompt, cwd: machine.folder("notes"), prompt: `please $(touch ${executed}) and \`touch ${executed}\` explain` });

    expect(existsSync(executed)).toBe(false);
    expect(JSON.stringify(hooks)).not.toContain('"args"');
  });

  it("reports a prompt with megabytes of quoted text in time", async () => {
    const run = await machine.runHook({ ...recorded.prompt, cwd: machine.folder("notes"), prompt: '{"a":"\\"}'.repeat(100_000) });

    expect(run).toEqual(quietSuccess);
    expect(listener.reports).toHaveLength(1);
    expect(run.milliseconds).toBeLessThan(2000);
  });

  it("reports a prompt with a long run of backslashes in time", async () => {
    const run = await machine.runHook({ ...recorded.prompt, cwd: machine.folder("notes"), prompt: "\\".repeat(200_000) });

    expect(run).toEqual(quietSuccess);
    expect(listener.reports).toHaveLength(1);
    expect(run.milliseconds).toBeLessThan(2000);
  });

  it("succeeds without a sign of life when it cannot remember when it sent one", async () => {
    const cwd = machine.folder("notes");
    const signs = join(machine.home, "plugin-data");
    writeFileSync(signs, "");

    expect(await reported({ ...recorded.subagentStop, cwd })).toEqual([]);
    rmSync(signs);
    machine.program("mkdir", '#!/bin/sh\n/bin/mkdir "$@" && { [ "$1" = -p ] || chmod 500 "$1"; }\n');
    expect(await reported({ ...recorded.subagentStop, cwd })).toEqual([]);
  });
});

describe("the place", () => {
  it.each([
    ["git@github.com:acme/portal.git", "acme/portal"],
    ["https://github.com/acme/portal", "acme/portal"],
    ["https://robin:password@GitHub.com/acme/portal.git/", "acme/portal"],
    ["ssh://git@ssh.github.com:443/acme/portal.git", "acme/portal"],
    ["git@gitlab.com:acme/websites/portal.git", "gitlab.com/acme/websites/portal"],
    ["https://token@git.example.com:8443/acme/portal.git", "git.example.com/acme/portal"],
  ])("with the remote %s is the repository %s", async (url, id) => {
    const cwd = machine.repository("checkout", { origin: url });

    expect(await reported({ ...recorded.prompt, cwd })).toMatchObject([{ place: { kind: "repository", id, name: id }, branch: "main" }]);
  });

  it("is the repository at GitHub when another remote is elsewhere, and the one of origin when both are there", async () => {
    const mirrored = machine.repository("mirrored", { origin: "git@gitlab.com:acme/mirror.git", github: "git@github.com:acme/portal.git" });
    const forked = machine.repository("forked", { "a-upstream": "git@github.com:other/portal.git", origin: "git@github.com:acme/portal.git" });

    expect(await reported({ ...recorded.prompt, cwd: mirrored })).toMatchObject([{ place: { id: "acme/portal" } }]);
    expect(await reported({ ...recorded.prompt, cwd: forked })).toMatchObject([{ place: { id: "acme/portal" } }]);
  });

  it("is the same in a folder inside the repository", async () => {
    machine.repository("checkout", { origin: "git@github.com:acme/portal.git" });

    expect(await reported({ ...recorded.prompt, cwd: machine.folder("checkout/apps/web") })).toMatchObject([{ place: { id: "acme/portal" } }]);
  });

  it("is a folder named after the last part of the path outside a repository, also when the folder is gone", async () => {
    const place = { kind: "folder", id: 'my "best" \\ notes é', name: 'my "best" \\ notes é' };

    expect(await reported({ ...recorded.prompt, cwd: machine.folder(place.name) })).toMatchObject([{ place, branch: null }]);
    expect(await reported({ ...recorded.prompt, cwd: "/gone/portal" })).toMatchObject([{ place: { kind: "folder", id: "portal", name: "portal" }, branch: null }]);
    expect(listener.reports.map(({ body }) => body).join()).not.toMatch(/gone|work/);
  });

  it.each([{}, { origin: "/srv/git/secret.git" }, { origin: "file:///srv/git/secret.git" }, { origin: "../secret" }, { origin: "https://dev:secret/part@github.com/srv/portal" }])(
    "is a folder in a repository with the remotes %j",
    async (remotes: Record<string, string>) => {
      const cwd = machine.repository("portal", remotes);

      expect(await reported({ ...recorded.prompt, cwd })).toMatchObject([{ place: { kind: "folder", id: "portal", name: "portal" }, branch: "main" }]);
      expect(listener.reports[0]!.body).not.toMatch(/srv|secret/);
    },
  );

  it("is the one of the session when Claude Code was started from a git hook of another repository", async () => {
    const other = machine.repository("other", { origin: "git@github.com:other/website.git" }, "other");
    const cwd = machine.repository("checkout", { origin: "git@github.com:acme/portal.git" });
    const env = { GIT_DIR: join(other, ".git"), GIT_WORK_TREE: other };

    expect(await reported({ ...recorded.prompt, cwd }, { env })).toMatchObject([{ place: { id: "acme/portal" }, branch: "main" }]);
  });

  it("has no branch when none is checked out", async () => {
    const cwd = machine.repository("checkout", { origin: "git@github.com:acme/portal.git" });
    machine.git(cwd, "-c", "user.name=Dev", "-c", "user.email=dev@example.com", "commit", "--allow-empty", "--message", "Start");
    machine.git(cwd, "checkout", "--detach");

    expect(await reported({ ...recorded.prompt, cwd })).toMatchObject([{ place: { id: "acme/portal" }, branch: null }]);
  });
});

describe("signs of life", () => {
  it("are sent at most once every 5 minutes per session, while prompts and stops always are", async () => {
    const cwd = machine.folder("notes");
    const other = { ...recorded.toolUse, cwd, session_id: "session-2" };

    expect(await reported({ ...recorded.toolUse, cwd })).toHaveLength(1);
    expect(await reported({ ...recorded.subagentStop, cwd })).toHaveLength(0);
    expect(await reported(other)).toHaveLength(1);
    expect(await reported({ ...recorded.prompt, cwd })).toHaveLength(1);
    expect(await reported({ ...recorded.stop, cwd })).toHaveLength(1);
    expect(await reported({ ...recorded.toolUse, cwd }, { minutesLater: 4.9 })).toHaveLength(0);
    expect(await reported({ ...recorded.toolUse, cwd }, { minutesLater: 5.1 })).toHaveLength(1);
    expect(await reported({ ...recorded.toolUse, cwd }, { minutesLater: 10 })).toHaveLength(0);
  });

  it("are sent once when many tools finish at the same time", async () => {
    const cwd = machine.folder("notes");
    const finishTogether = (minutesLater: number) => Promise.all(Array.from({ length: 12 }, () => machine.runHook({ ...recorded.toolUse, cwd }, { minutesLater })));

    await finishTogether(0);
    expect(listener.reports).toHaveLength(1);
    await finishTogether(6);
    expect(listener.reports).toHaveLength(2);
  });

  it("are forgotten a day after the last one when a session starts, and not before", async () => {
    const cwd = machine.folder("notes");
    const remembered = join(machine.home, "plugin-data", "signs-of-life");
    const dayAndAnHourAgo = Date.now() / 1000 - 25 * 60 * 60;
    await reported({ ...recorded.toolUse, cwd, session_id: "yesterday" });
    await reported({ ...recorded.toolUse, cwd, session_id: "today" });
    utimesSync(join(remembered, "yesterday"), dayAndAnHourAgo, dayAndAnHourAgo);

    expect(await reported({ ...recorded.sessionStart, cwd, session_id: "new" })).toHaveLength(1);

    expect(readdirSync(remembered)).toEqual(["today"]);
    expect(await reported({ ...recorded.toolUse, cwd, session_id: "today" })).toHaveLength(0);
  });
});

describe("the address and the token", () => {
  it("come from the environment when both are set there", async () => {
    const env = { HUYGEN_ADDRESS: `${listener.address}/`, HUYGEN_TOKEN: "token-of-the-server", CLAUDE_PLUGIN_OPTION_ADDRESS: "", CLAUDE_PLUGIN_OPTION_TOKEN: "" };

    await reported({ ...recorded.prompt, cwd: machine.folder("notes") }, { env });

    expect(listener.reports).toMatchObject([{ url: "/v1/agent-events", headers: { authorization: "Bearer token-of-the-server" } }]);
  });

  it("are never mixed, so a token of the options goes to no other address", async () => {
    await reported({ ...recorded.prompt, cwd: machine.folder("notes") }, { env: { HUYGEN_ADDRESS: "http://127.0.0.1:9" } });

    expect(listener.reports).toMatchObject([{ headers: { authorization: "Bearer token-of-the-options" } }]);
  });

  it("are asked for by the plugin, with the token as a secret", () => {
    expect(marketplace.plugins[0].name).toBe(manifest.name);
    expect(manifest.userConfig).toMatchObject({ address: { type: "string", required: true }, token: { type: "string", required: true, sensitive: true } });
  });

  it("are never sent unencrypted to an address without http or https", async () => {
    const env = { CLAUDE_PLUGIN_OPTION_ADDRESS: listener.address.replace("http://", "") };

    expect(await machine.runHook({ ...recorded.prompt, cwd: machine.folder("notes") }, { env })).toEqual(quietSuccess);

    expect(listener.reports).toEqual([]);
  });

  it("are missing without harm", async () => {
    expect(await reported({ ...recorded.prompt, cwd: machine.folder("notes") }, { env: { CLAUDE_PLUGIN_OPTION_TOKEN: "" } })).toEqual([]);
  });
});

describe("a Huygen that cannot be reached", () => {
  it.each(["prompt", "sessionEnd"] as const)("costs a %s at most 2 seconds and no error when it does not answer", async (recording) => {
    const silent = await startListener({ answers: false });
    try {
      const run = await machine.runHook({ ...recorded[recording], cwd: machine.folder("notes") }, { env: { CLAUDE_PLUGIN_OPTION_ADDRESS: silent.address } });

      expect(run).toEqual(quietSuccess);
      expect(run.milliseconds).toBeLessThan(2000);
      expect(silent.reports).toHaveLength(1);
    } finally {
      silent.stop();
    }
  });

  it("costs no error when nothing listens", async () => {
    expect(await machine.runHook({ ...recorded.prompt, cwd: machine.folder("notes") }, { env: { CLAUDE_PLUGIN_OPTION_ADDRESS: "http://127.0.0.1:9" } })).toEqual(quietSuccess);
  });
});
