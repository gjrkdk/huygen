import { describe, expect, it } from "vitest";
import { viesVatChecker } from "../src/vies";

function answering(body: unknown, status = 200) {
  const requests: { url: string; body: unknown }[] = [];
  const fetchImplementation = (async (url: string, init: RequestInit) => {
    requests.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { check: viesVatChecker(fetchImplementation), requests };
}

const request = { countryCode: "DE", vatNumber: "123456789", requester: { countryCode: "NL", vatNumber: "123456789B01" } };

describe("viesVatChecker", () => {
  it("sends the requester and returns a valid number with its proof", async () => {
    const vies = answering({ valid: true, requestIdentifier: "WAPIAAAAZ1", name: "ACME GMBH", address: "BERLIN" });

    expect(await vies.check(request)).toEqual({
      outcome: "valid",
      consultationNumber: "WAPIAAAAZ1",
      name: "ACME GMBH",
      address: "BERLIN",
    });
    expect(vies.requests[0]!.body).toEqual({
      countryCode: "DE",
      vatNumber: "123456789",
      requesterMemberStateCode: "NL",
      requesterNumber: "123456789B01",
    });
  });

  it("treats the placeholders of an invalid number as absent", async () => {
    const vies = answering({ valid: false, requestIdentifier: "", name: "---", address: "---" });

    expect(await vies.check({ ...request, requester: null })).toEqual({
      outcome: "invalid",
      consultationNumber: null,
      name: null,
      address: null,
    });
    expect(vies.requests[0]!.body).toEqual({ countryCode: "DE", vatNumber: "123456789" });
  });

  it.each([
    ["a member state outage", 200, { valid: false, userError: "MS_UNAVAILABLE" }],
    ["a failed action", 200, { actionSucceed: false, errorWrappers: [{ error: "MS_UNAVAILABLE" }] }],
    ["a server error", 500, {}],
  ])("is unavailable on %s", async (_, status, body) => {
    expect(await answering(body, status).check(request)).toEqual({ outcome: "unavailable" });
  });

  it("is unavailable when the call fails", async () => {
    const check = viesVatChecker((async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch);

    expect(await check(request)).toEqual({ outcome: "unavailable" });
  });
});
