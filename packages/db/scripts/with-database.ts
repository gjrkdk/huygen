import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { migrate } from "../src/migrate";
import { startPostgres, startTemporaryPostgres, type RunningPostgres } from "../src/postgres";

const developmentDirectory = fileURLToPath(new URL("../../../.data/postgres", import.meta.url));

const args = process.argv.slice(2);
const temporary = args[0] === "--temporary";
if (temporary) args.shift();
if (args[0] === "--") args.shift();
const [command, ...commandArgs] = args;

if (!command) {
  console.error("Usage: with-database [--temporary] -- <command> [args...]");
  process.exit(1);
}

const postgres = await providedOrStartedPostgres();
await migrate(postgres.url);

const child = spawn(command, commandArgs, {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: postgres.url },
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => child.kill(signal));
}

child.on("exit", async (code, signal) => {
  await postgres.stop();
  process.exitCode = code ?? (signal ? 1 : 0);
});

async function providedOrStartedPostgres(): Promise<RunningPostgres> {
  const url = process.env.DATABASE_URL;
  if (url) {
    return { url, stop: async () => {} };
  }
  return temporary ? startTemporaryPostgres() : startPostgres(developmentDirectory);
}
