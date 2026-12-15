import { randomUUID } from "node:crypto";
import { expect, inject } from "vitest";
import { fakeEmailTransport, fakePeppolTransport, type HarvestCredentials, type ImportData, type PublishedDay } from "@huygen/domain";
import { createApi } from "../src/index";

export const password = "correct horse battery";

export interface Session {
  user: { id: string; email: string };
  workspaceId: string;
  role: string;
}

const authSecret = "a-test-secret-that-is-long-enough-for-better-auth";

export const peppol = fakePeppolTransport();

export const email = fakeEmailTransport({ sendingAddress: "invoices@huygen.example", refusedRecipients: ["refused@example.com"] });

export const webhookSecret = "a-webhook-secret-for-tests";

export const ecb = {
  history: [] as PublishedDay[],
  reachable: true,
};

export const harvest = {
  account: { clients: [], projects: [], tasks: [], timeEntries: [] } as ImportData,
  fetched: [] as HarvestCredentials[],
};

export const api = createApi({
  databaseUrl: inject("databaseUrl"),
  authSecret,
  fetchReferenceRates: async () => {
    if (!ecb.reachable) throw new Error("The ECB cannot be reached.");
    return ecb.history;
  },
  checkVat: async () => ({ outcome: "unavailable" }),
  peppolTransport: peppol,
  recommandWebhookSecret: webhookSecret,
  emailTransport: email,
  fetchHarvest: async (credentials) => {
    harvest.fetched.push(credentials);
    return harvest.account;
  },
});

export const apiWithoutWebhook = createApi({
  databaseUrl: inject("databaseUrl"),
  authSecret,
  checkVat: async () => ({ outcome: "unavailable" }),
  peppolTransport: peppol,
});

export const apiWithoutPeppol = createApi({ databaseUrl: inject("databaseUrl"), authSecret });

export function uniqueEmail() {
  return `${randomUUID()}@example.com`;
}

export function send(method: string, path: string, body: unknown, cookie?: string) {
  return api.request(path, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

export function post(path: string, body: unknown, cookie?: string) {
  return send("POST", path, body, cookie);
}

export function get(path: string, headers: Record<string, string> = {}) {
  return api.request(path, { headers });
}

export function cookieFrom(response: Response) {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

export async function signUp(email = uniqueEmail()) {
  const response = await post("/v1/sign-up", { email, password });
  expect(response.status).toBe(201);
  return { email, cookie: cookieFrom(response), session: (await response.json()) as Session };
}

export async function expectInvalidInput(response: Response, fields: Record<string, unknown>) {
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({ error: "Some fields are not filled in correctly.", fields });
}
