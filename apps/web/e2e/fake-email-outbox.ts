import { readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const fakeEmailOutbox = join(tmpdir(), `huygen-e2e-outbox-${Number(process.env.E2E_PORT ?? 3197)}`);

function decodedQuotedPrintable(encoded: string) {
  const bytes = encoded.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return Buffer.from(bytes, "latin1").toString("utf8");
}

function textOf(raw: string) {
  const part = /Content-Type: text\/plain; charset=utf-8\r?\nContent-Transfer-Encoding: quoted-printable\r?\n\r?\n([\s\S]*?)\r?\n----/.exec(raw);
  if (part) return decodedQuotedPrintable(part[1]!);
  const [headers = "", ...body] = raw.split(/\r?\n\r?\n/);
  const singlePlainText =
    /^Content-Type: text\/plain; charset=utf-8$/m.test(headers) && /^Content-Transfer-Encoding: quoted-printable$/m.test(headers);
  return singlePlainText ? decodedQuotedPrintable(body.join("\n\n")) : "";
}

export async function emailsTo(address: string) {
  const files = await readdir(fakeEmailOutbox).catch(() => []);
  const raws = await Promise.all(files.map((file) => readFile(join(fakeEmailOutbox, file), "utf8")));
  return raws.filter((raw) => new RegExp(`^To: .*${address}`, "m").test(raw)).map((raw) => ({ raw, text: textOf(raw) }));
}
