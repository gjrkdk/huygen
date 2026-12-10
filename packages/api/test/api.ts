import { randomUUID } from "node:crypto";
import { expect, inject } from "vitest";
import { createApi } from "../src/index";

export const password = "correct horse battery";

export interface Session {
  user: { id: string; email: string };
  workspaceId: string;
  role: string;
}

export const api = createApi({
  databaseUrl: inject("databaseUrl"),
  authSecret: "a-test-secret-that-is-long-enough-for-better-auth",
  checkVat: async () => ({ outcome: "unavailable" }),
});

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
