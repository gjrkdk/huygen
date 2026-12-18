import { describe, expect, it } from "vitest";
import { createApi } from "../src/index";
import { password, sharedDatabaseOptions, uniqueEmail } from "./api";

const api = createApi(sharedDatabaseOptions);

function signUpFrom(address: string | undefined) {
  return api.request("/v1/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json", ...(address ? { "x-forwarded-for": address } : {}) },
    body: JSON.stringify({ name: "Ada Lovelace", email: uniqueEmail(), password }),
  });
}

describe("the limit on signing up", () => {
  it("refuses the 6th sign up from one address within an hour and still lets another address sign up", async () => {
    for (let attempt = 1; attempt <= 5; attempt++) expect((await signUpFrom("203.0.113.1")).status).toBe(201);

    const refused = await signUpFrom("203.0.113.1");
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "Too many sign up attempts from this address. Try again later." });
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);

    expect((await signUpFrom("203.0.113.2")).status).toBe(201);
  });

  it("takes the address the proxy appended, not one the client made up", async () => {
    for (let attempt = 1; attempt <= 5; attempt++) expect((await signUpFrom(`198.51.100.${attempt}, 203.0.113.3`)).status).toBe(201);
    expect((await signUpFrom("198.51.100.9, 203.0.113.3")).status).toBe(429);
  });

  it("counts sign ups through an invitation too", async () => {
    for (let attempt = 1; attempt <= 5; attempt++) await signUpFrom("203.0.113.4");
    const response = await api.request("/v1/invitations/some-token/sign-up", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.4" },
      body: JSON.stringify({ name: "Grace", email: uniqueEmail(), password }),
    });
    expect(response.status).toBe(429);
  });

  it("does not limit a request without an address", async () => {
    for (let attempt = 1; attempt <= 6; attempt++) expect((await signUpFrom(undefined)).status).toBe(201);
  });

  it("allows as many attempts as the configured number", async () => {
    const generous = createApi({ ...sharedDatabaseOptions, signUpAttemptsPerHour: 7 });
    const from = () =>
      generous.request("/v1/sign-up", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.5" },
        body: JSON.stringify({ name: "Ada Lovelace", email: uniqueEmail(), password }),
      });
    for (let attempt = 1; attempt <= 7; attempt++) expect((await from()).status).toBe(201);
    expect((await from()).status).toBe(429);
  });
});
