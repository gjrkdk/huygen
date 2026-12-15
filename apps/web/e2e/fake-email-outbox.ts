import { readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const fakeEmailOutbox = join(tmpdir(), `huygen-e2e-outbox-${Number(process.env.E2E_PORT ?? 3197)}`);

export async function emailsTo(address: string) {
  const files = await readdir(fakeEmailOutbox).catch(() => []);
  const messages = await Promise.all(files.map((file) => readFile(join(fakeEmailOutbox, file), "utf8")));
  return messages.filter((message) => message.includes(address));
}
