import { expect } from "vitest";
import { api, post } from "./api";

export const place = { kind: "repository", id: "acme/portal", name: "acme/portal" };
export const timeZone = "Europe/Amsterdam";

const minute = 60_000;

export function daysAgo(days: number) {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(Date.now() - days * 24 * 60 * minute));
}

export function today() {
  return daysAgo(0);
}

async function addedMachine(cookie: string) {
  return (await (await post("/v1/profile/machines", { name: "Laptop", typesPrompts: true }, cookie)).json()) as { machine: { id: string }; token: string };
}

async function report(token: string, kind: "prompt" | "stop", at: string) {
  const response = await api.request("/v1/agent-events", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ agent: "Claude Code", sessionId: "session/1", kind, at, place, branch: "main" }),
  });
  expect(response.status).toBe(204);
}

export async function reportedSession(cookie: string) {
  const { machine, token } = await addedMachine(cookie);
  const at = new Date().toISOString();
  await report(token, "prompt", at);
  return { at, machine, token };
}

export async function finishedSession(cookie: string, minutes: number) {
  const { token } = await addedMachine(cookie);
  const stoppedAt = Date.now();
  await report(token, "prompt", new Date(stoppedAt - minutes * minute).toISOString());
  await report(token, "stop", new Date(stoppedAt).toISOString());
  return { token };
}

export async function addProject(cookie: string, name = "Website") {
  const created = async (path: string, body: unknown) => ((await (await post(path, body, cookie)).json()) as { id: string }).id;
  const clientId = await created("/v1/clients", { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  return created("/v1/projects", { clientId, name, hourlyRate: { amount: 9550, currency: "EUR" } });
}
