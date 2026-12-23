import { execFileSync, spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import recorded from "./recorded-hook-inputs.json" with { type: "json" };

const repositoryRoot = join(import.meta.dirname, "../../..");

function readJson(path: string) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export const marketplace = readJson(join(repositoryRoot, ".claude-plugin/marketplace.json"));
const pluginRoot = join(repositoryRoot, marketplace.plugins[0].source);
export const manifest = readJson(join(pluginRoot, ".claude-plugin/plugin.json"));
export const { hooks } = readJson(join(pluginRoot, "hooks/hooks.json"));

export { recorded };

export interface HookInput {
  hook_event_name: string;
  [field: string]: unknown;
}

export interface Report {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingHttpHeaders;
  body: string;
  event: { agent: string; sessionId: string; kind: string; at: string; place: { kind: string; id: string; name: string }; branch: string | null };
}

export async function startListener({ answers = true } = {}) {
  const reports: Report[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      reports.push({ method: request.method, url: request.url, headers: request.headers, body, event: JSON.parse(body) });
      if (answers) response.writeHead(401).end("Huygen does not know this token.");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    reports,
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop() {
      server.closeAllConnections();
      server.close();
    },
  };
}

const clock = `#!/usr/bin/env node
const now = new Date(Date.now() + Number(process.env.MINUTES_LATER) * 60000);
const format = process.argv.at(-1).slice(1);
console.log(format.replace("%s", String(Math.floor(now / 1000))).replace("%Y-%m-%dT%H:%M:%SZ", now.toISOString().slice(0, 19) + "Z"));
`;

export function createMachine(address: string) {
  const home = mkdtempSync(join(tmpdir(), "huygen-plugin-"));
  const programs = join(home, "programs");
  const programsOfLater = join(home, "programs-of-later");
  mkdirSync(programs);
  mkdirSync(programsOfLater);

  function program(name: string, source: string, directory = programs) {
    writeFileSync(join(directory, name), source);
    chmodSync(join(directory, name), 0o755);
  }

  program("date", clock, programsOfLater);

  function git(directory: string, ...args: string[]) {
    execFileSync("git", ["-C", directory, ...args], { env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: "1" }, stdio: "ignore" });
  }

  function folder(name: string) {
    const directory = join(home, "work", name);
    mkdirSync(directory, { recursive: true });
    return directory;
  }

  function repository(name: string, remotes: Record<string, string>, branch = "main") {
    const directory = folder(name);
    git(directory, "init", "--initial-branch", branch);
    for (const [remote, url] of Object.entries(remotes)) git(directory, "remote", "add", remote, url);
    return directory;
  }

  async function runHook(input: HookInput, { env = {}, minutesLater = 0 }: { env?: Record<string, string>; minutesLater?: number } = {}) {
    const { command } = hooks[input.hook_event_name][0].hooks[0];
    const startedAt = performance.now();
    const run = spawn("sh", ["-c", command], {
      cwd: home,
      env: {
        PATH: [programs, ...(minutesLater ? [programsOfLater] : []), process.env.PATH].join(delimiter),
        HOME: home,
        GIT_CONFIG_NOSYSTEM: "1",
        CLAUDE_PLUGIN_ROOT: pluginRoot,
        CLAUDE_PLUGIN_DATA: join(home, "plugin-data"),
        CLAUDE_PLUGIN_OPTION_ADDRESS: address,
        CLAUDE_PLUGIN_OPTION_TOKEN: "token-of-the-options",
        MINUTES_LATER: String(minutesLater),
        ...env,
      },
    });
    let printed = "";
    run.stdout.on("data", (chunk) => (printed += chunk));
    run.stderr.on("data", (chunk) => (printed += chunk));
    run.stdin.end(JSON.stringify(input));
    const status = await new Promise<number | null>((resolve) => run.on("close", resolve));
    return { status, printed, milliseconds: performance.now() - startedAt };
  }

  return { home, program, git, folder, repository, runHook, remove: () => rmSync(home, { recursive: true, force: true }) };
}
