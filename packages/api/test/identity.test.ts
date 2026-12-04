import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, inject, it } from "vitest";
import { createApi, type Api } from "../src/index";

const password = "correct horse battery";

interface Session {
  user: { id: string; email: string };
  workspaceId: string;
  role: string;
}

interface Workspace {
  id: string;
}

let api: Api;

beforeAll(() => {
  api = createApi({ databaseUrl: inject("databaseUrl"), authSecret: "a-test-secret-that-is-long-enough-for-better-auth" });
});

function uniqueEmail() {
  return `${randomUUID()}@example.com`;
}

function post(path: string, body: unknown, cookie?: string) {
  return api.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

function get(path: string, headers: Record<string, string> = {}) {
  return api.request(path, { headers });
}

function cookieFrom(response: Response) {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

async function signUp(email = uniqueEmail()) {
  const response = await post("/v1/sign-up", { email, password });
  expect(response.status).toBe(201);
  return { email, cookie: cookieFrom(response), session: (await response.json()) as Session };
}

describe("sign-up", () => {
  it("creates a user and a workspace owned by that user, and signs them in", async () => {
    const email = uniqueEmail();

    const response = await post("/v1/sign-up", { email, password });

    expect(response.status).toBe(201);
    const session = await response.json();
    expect(session).toEqual({
      user: { id: expect.any(String), email },
      workspaceId: expect.any(String),
      role: "owner",
    });
    expect(await (await get("/v1/session", { cookie: cookieFrom(response) })).json()).toEqual(session);
  });

  it("refuses an email address that already has an account", async () => {
    const { email } = await signUp();

    const response = await post("/v1/sign-up", { email, password });

    expect(response.status).toBe(422);
  });

  it("refuses a password shorter than eight characters", async () => {
    expect((await post("/v1/sign-up", { email: uniqueEmail(), password: "short" })).status).toBe(400);
  });
});

describe("sign-in and sign-out", () => {
  it("signs in with the password chosen at sign-up", async () => {
    const { email, session } = await signUp();

    const response = await post("/v1/sign-in", { email, password });

    expect(response.status).toBe(200);
    expect(await (await get("/v1/session", { cookie: cookieFrom(response) })).json()).toEqual(session);
  });

  it("refuses a wrong password", async () => {
    const { email } = await signUp();

    expect((await post("/v1/sign-in", { email, password: "wrong password" })).status).toBe(401);
  });

  it("ends the session on sign-out", async () => {
    const { cookie } = await signUp();

    const response = await post("/v1/sign-out", {}, cookie);

    expect(response.status).toBe(204);
    expect((await get("/v1/session", { cookie })).status).toBe(401);
  });
});

describe("a visitor without a session", () => {
  it.each([
    ["GET", "/v1/session"],
    ["GET", "/v1/workspace"],
    ["GET", "/v1/status"],
    ["POST", "/v1/sign-out"],
    ["GET", "/v1/anything-else"],
  ])("is refused at %s %s", async (method, path) => {
    const response = await api.request(path, { method });

    expect(response.status).toBe(401);
  });
});

describe("one signed-in user and another workspace", () => {
  it("cannot reach the other workspace through the API", async () => {
    const ours = await signUp();
    const theirs = await signUp();

    const attempts = await Promise.all([
      get("/v1/workspace", { cookie: ours.cookie }),
      get(`/v1/workspace?workspaceId=${theirs.session.workspaceId}`, { cookie: ours.cookie }),
      get("/v1/workspace", { cookie: ours.cookie, "x-workspace-id": theirs.session.workspaceId }),
      get(`/v1/workspaces/${theirs.session.workspaceId}`, { cookie: ours.cookie }),
    ]);

    const [plain, byQuery, byHeader, byPath] = attempts;
    for (const response of [plain, byQuery, byHeader]) {
      expect(((await response!.json()) as Workspace).id).toBe(ours.session.workspaceId);
    }
    expect(byPath!.status).toBe(404);
    expect(ours.session.workspaceId).not.toBe(theirs.session.workspaceId);
  });
});
