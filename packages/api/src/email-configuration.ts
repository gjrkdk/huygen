import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fakeEmailTransport, type EmailTransport } from "@huygen/domain";
import { rawMessageOf, smtpEmailTransport } from "./smtp";

export type EmailEnvironment = Readonly<Record<string, string | undefined>>;

const defaultSmtpPort = 587;

function portOf(port: string | undefined) {
  if (!port?.trim()) return defaultSmtpPort;
  const number = Number(port);
  if (!Number.isInteger(number) || number < 1 || number > 65535) throw new Error("SMTP_PORT needs a port number from 1 to 65535.");
  return number;
}

function smtpFrom(environment: EmailEnvironment) {
  const host = environment.SMTP_HOST?.trim();
  const sendingAddress = environment.EMAIL_FROM?.trim();
  if (!host || !sendingAddress) throw new Error("EMAIL_TRANSPORT is smtp, so SMTP_HOST and EMAIL_FROM need to be set.");
  const user = environment.SMTP_USER?.trim();
  const pass = environment.SMTP_PASSWORD;
  if (Boolean(user) !== Boolean(pass)) throw new Error("SMTP_USER and SMTP_PASSWORD go together: set both, or neither.");
  return smtpEmailTransport({ host, port: portOf(environment.SMTP_PORT), auth: user && pass ? { user, pass } : null, sendingAddress });
}

function addressesOf(list: string | undefined) {
  return (list ?? "")
    .split(",")
    .map((address) => address.trim())
    .filter((address) => address !== "");
}

function fakeFrom(environment: EmailEnvironment): EmailTransport {
  const sendingAddress = environment.EMAIL_FROM?.trim();
  const fake = fakeEmailTransport({
    ...(sendingAddress ? { sendingAddress } : {}),
    refusedRecipients: addressesOf(environment.EMAIL_FAKE_REFUSED_RECIPIENTS),
  });
  const outbox = environment.EMAIL_FAKE_OUTBOX?.trim();
  if (!outbox) return fake;
  return {
    sendingAddress: fake.sendingAddress,
    async send(email) {
      await fake.send(email);
      await mkdir(outbox, { recursive: true });
      await writeFile(join(outbox, `${new Date().toISOString().replace(/[:.]/g, "")}-${randomUUID()}.eml`), await rawMessageOf(email));
    },
  };
}

function dailyLimitOf(limit: string | undefined) {
  if (!limit?.trim()) return null;
  const number = Number(limit);
  if (!Number.isInteger(number) || number < 1) throw new Error("EMAIL_DAILY_LIMIT needs a whole number above zero.");
  return number;
}

function transportFrom(environment: EmailEnvironment): EmailTransport | null {
  const transport = environment.EMAIL_TRANSPORT?.trim();
  if (!transport) return null;
  if (transport === "smtp") return smtpFrom(environment);
  if (transport !== "fake") {
    throw new Error(`EMAIL_TRANSPORT is "${transport}"; leave it out, set it to "smtp", or to "fake" for development and tests.`);
  }
  return fakeFrom(environment);
}

export function emailTransportFrom(environment: EmailEnvironment): EmailTransport | null {
  const transport = transportFrom(environment);
  if (!transport) return null;
  return { sendingAddress: transport.sendingAddress, dailyLimit: dailyLimitOf(environment.EMAIL_DAILY_LIMIT), send: (email) => transport.send(email) };
}
