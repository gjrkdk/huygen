import { existsSync } from "node:fs";
import { mkdir, mkdtemp } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";

export interface RunningPostgres {
  url: string;
  stop(): Promise<void>;
}

const credentials = { user: "huygen", password: "huygen" };

export async function startPostgres(directory: string): Promise<RunningPostgres> {
  await mkdir(directory, { recursive: true });
  return start(directory, true);
}

export async function startTemporaryPostgres(): Promise<RunningPostgres> {
  return start(await mkdtemp(join(tmpdir(), "huygen-postgres-")), false);
}

async function start(directory: string, persistent: boolean): Promise<RunningPostgres> {
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir: directory,
    port,
    ...credentials,
    persistent,
    onLog: () => {},
  });
  if (!existsSync(join(directory, "PG_VERSION"))) {
    await server.initialise();
  }
  await server.start();
  return {
    url: `postgres://${credentials.user}:${credentials.password}@localhost:${port}/postgres`,
    stop: () => server.stop(),
  };
}

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "localhost", () => {
      const address = probe.address();
      probe.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("No free port"))));
    });
  });
}
