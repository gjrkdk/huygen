import { describe, expect, it } from "vitest";
import { createApi, hostedFrom } from "../src/index";
import { password, sharedDatabaseOptions, uniqueEmail } from "./api";

const hosted = createApi({ ...sharedDatabaseOptions, hosted: true });

function signUp(agreement: { agreedToTerms?: boolean }) {
  return hosted.request("/v1/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Ada Lovelace", email: uniqueEmail(), password, ...agreement }),
  });
}

describe("signing up on the hosted version", () => {
  it("is refused without agreeing to the terms and the privacy statement", async () => {
    const refused = await signUp({});

    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ fields: { agreedToTerms: "Agree to the terms and the privacy statement to sign up." } });
  });

  it("works after agreeing, and the profile shows when", async () => {
    const signedUp = await signUp({ agreedToTerms: true });
    expect(signedUp.status).toBe(201);

    const cookie = signedUp.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    const profile = (await (await hosted.request("/v1/profile", { headers: { cookie } })).json()) as { agreedToTermsAt: string };
    expect(Date.parse(profile.agreedToTermsAt)).toBeGreaterThan(Date.now() - 60_000);
  });
});

describe("HOSTED", () => {
  it("is off when left out", () => {
    expect(hostedFrom({})).toBe(false);
    expect(hostedFrom({ HOSTED: " " })).toBe(false);
  });

  it("takes true or false", () => {
    expect(hostedFrom({ HOSTED: "true" })).toBe(true);
    expect(hostedFrom({ HOSTED: "false" })).toBe(false);
  });

  it("refuses any other value with a message that says what it takes", () => {
    expect(() => hostedFrom({ HOSTED: "yes" })).toThrow('HOSTED is "yes"; leave it out, or set it to "true" or "false".');
  });
});
