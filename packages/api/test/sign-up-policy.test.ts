import { startEmptyDatabase } from "@huygen/domain/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApi, signUpAttemptsFrom, signUpPolicyFrom } from "../src/index";
import { password, sharedDatabaseOptions, uniqueEmail } from "./api";

let postgres: Awaited<ReturnType<typeof startEmptyDatabase>>;
let api: ReturnType<typeof createApi>;

beforeAll(async () => {
  postgres = await startEmptyDatabase();
  api = createApi({ databaseUrl: postgres.url, authSecret: sharedDatabaseOptions.authSecret });
}, 60_000);

afterAll(() => postgres.stop());

function signUp() {
  return api.request("/v1/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Ada Lovelace", email: uniqueEmail(), password }),
  });
}

async function signUpState() {
  const response = await api.request("/v1/sign-up");
  expect(response.status).toBe(200);
  return response.json();
}

describe("sign up under first, the default", () => {
  it("is open until the first account exists, then refuses with the use case's message", async () => {
    expect(await signUpState()).toEqual({ open: true });
    expect((await signUp()).status).toBe(201);

    expect(await signUpState()).toEqual({ open: false });
    const refused = await signUp();
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "Sign up is closed on this server. Ask someone in a workspace to invite you." });
  });
});

const emailSetUp = { EMAIL_TRANSPORT: "smtp", BETTER_AUTH_URL: "https://huygen.example" };

const openNeedsEmail =
  'SIGN_UP is "open", which needs email: every new account confirms its address through a link. Set EMAIL_TRANSPORT to "smtp" with SMTP_HOST and EMAIL_FROM, and BETTER_AUTH_URL to the address of this server.';

describe("SIGN_UP", () => {
  it("is first when left out", () => {
    expect(signUpPolicyFrom({})).toBe("first");
    expect(signUpPolicyFrom({ SIGN_UP: " " })).toBe("first");
  });

  it("takes first or open", () => {
    expect(signUpPolicyFrom({ SIGN_UP: "first" })).toBe("first");
    expect(signUpPolicyFrom({ SIGN_UP: "open", ...emailSetUp })).toBe("open");
  });

  it.each([
    ["an email transport", { BETTER_AUTH_URL: emailSetUp.BETTER_AUTH_URL }],
    ["the address of the server", { EMAIL_TRANSPORT: emailSetUp.EMAIL_TRANSPORT }],
  ])("refuses open without %s, saying open sign up needs email and how to set it", (_, environment) => {
    expect(() => signUpPolicyFrom({ SIGN_UP: "open", ...environment })).toThrow(openNeedsEmail);
  });

  it("refuses another value, naming the allowed ones", () => {
    expect(() => signUpPolicyFrom({ SIGN_UP: "closed" })).toThrow(
      'SIGN_UP is "closed"; leave it out, or set it to "first" to let only the first account sign up by itself, or to "open" to let anyone sign up.',
    );
  });
});

describe("SIGN_UP_ATTEMPTS_PER_HOUR", () => {
  it("is 5 when left out", () => {
    expect(signUpAttemptsFrom({})).toBe(5);
    expect(signUpAttemptsFrom({ SIGN_UP_ATTEMPTS_PER_HOUR: " " })).toBe(5);
  });

  it("takes a whole number of 1 or more", () => {
    expect(signUpAttemptsFrom({ SIGN_UP_ATTEMPTS_PER_HOUR: "1000" })).toBe(1000);
  });

  it.each(["0", "-3", "2.5", "many"])("refuses %s, naming the variable", (value) => {
    expect(() => signUpAttemptsFrom({ SIGN_UP_ATTEMPTS_PER_HOUR: value })).toThrow(`SIGN_UP_ATTEMPTS_PER_HOUR is "${value}"`);
  });
});
