import { describe, expect, it } from "vitest";
import { createApi, freeAccessDaysFrom, stripeConfigurationFrom } from "../src/index";
import { email, sharedDatabaseOptions, uniqueEmail, cookieFrom, password } from "./api";

const stripe = stripeConfigurationFrom({
  STRIPE_SECRET_KEY: "sk_test_123",
  STRIPE_WEBHOOK_SECRET: "whsec_123",
  STRIPE_PRICE_MONTHLY: "price_monthly",
  STRIPE_PRICE_YEARLY: "price_yearly",
});

const acme = { name: "Acme", street: "Main Street 1", postalCode: "1011 AB", city: "Amsterdam", country: "NL" };

function apiOnThe(plan: "free plan" | "paid plan" | "server without billing") {
  return createApi({
    ...sharedDatabaseOptions,
    checkVat: async () => ({ outcome: "unavailable" }),
    emailTransport: email,
    stripe: plan === "server without billing" ? null : stripe,
    freeAccessDays: plan === "paid plan" ? 30 : 0,
  });
}

async function ownerOf(app: ReturnType<typeof apiOnThe>) {
  const response = await app.request("/v1/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Ada Lovelace", email: uniqueEmail(), password }),
  });
  expect(response.status).toBe(201);
  return cookieFrom(response);
}

function post(app: ReturnType<typeof apiOnThe>, path: string, body: unknown, cookie: string) {
  return app.request(path, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
}

async function addClients(app: ReturnType<typeof apiOnThe>, cookie: string, count: number) {
  const statuses = [];
  for (let index = 0; index < count; index++) statuses.push((await post(app, "/v1/clients", { ...acme, name: `Client ${index + 1}` }, cookie)).status);
  return statuses;
}

describe("the limits of the free plan in the REST API", () => {
  it("refuses a third client with 402, naming the limit", async () => {
    const app = apiOnThe("free plan");
    const cookie = await ownerOf(app);

    expect(await addClients(app, cookie, 2)).toEqual([201, 201]);
    const response = await post(app, "/v1/clients", acme, cookie);

    expect(response.status).toBe(402);
    expect(await response.json()).toEqual({
      error: "The free plan has at most 2 clients. Adding another client needs the paid plan: upgrade on the plan page in the settings.",
      limit: "clients",
      canUpgrade: true,
    });
  });

  it("refuses inviting a colleague with 402", async () => {
    const app = apiOnThe("free plan");
    const cookie = await ownerOf(app);

    const response = await post(app, "/v1/team/invitations", { email: uniqueEmail(), role: "member" }, cookie);

    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({ limit: "members" });
  });

  it("applies no limit on the paid plan or without billing", async () => {
    for (const plan of ["paid plan", "server without billing"] as const) {
      const app = apiOnThe(plan);
      const cookie = await ownerOf(app);

      expect(await addClients(app, cookie, 3)).toEqual([201, 201, 201]);
      expect((await post(app, "/v1/team/invitations", { email: uniqueEmail(), role: "member" }, cookie)).status).toBe(201);
    }
  });
});

describe("FREE_ACCESS_DAYS", () => {
  it("is 30 days when left out", () => {
    expect(freeAccessDaysFrom({})).toBe(30);
    expect(freeAccessDaysFrom({ FREE_ACCESS_DAYS: " " })).toBe(30);
  });

  it("takes a whole number of 0 or more", () => {
    expect(freeAccessDaysFrom({ FREE_ACCESS_DAYS: "0" })).toBe(0);
    expect(freeAccessDaysFrom({ FREE_ACCESS_DAYS: "14" })).toBe(14);
  });

  it("refuses anything else", () => {
    expect(() => freeAccessDaysFrom({ FREE_ACCESS_DAYS: "-1" })).toThrow(
      'FREE_ACCESS_DAYS is "-1"; leave it out for 30, or set it to a whole number of 0 or more.',
    );
    expect(() => freeAccessDaysFrom({ FREE_ACCESS_DAYS: "two weeks" })).toThrow('FREE_ACCESS_DAYS is "two weeks"');
  });
});
