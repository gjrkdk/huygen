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

  it("asks the EU VIES service unless it is given another address", async () => {
    const official = answering({ valid: true });
    await official.check(request);
    const requests: string[] = [];
    const elsewhere = viesVatChecker((async (url: string) => {
      requests.push(url);
      return new Response(JSON.stringify({ valid: true }));
    }) as unknown as typeof fetch, "http://localhost:3198/check-vat-number");
    await elsewhere(request);

    expect(official.requests[0]!.url).toBe("https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number");
    expect(requests).toEqual(["http://localhost:3198/check-vat-number"]);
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

  it.each(["MS_UNAVAILABLE", "TIMEOUT", "SERVER_BUSY", "GLOBAL_MAX_CONCURRENT_REQ", "MS_MAX_CONCURRENT_REQ"])(
    "is unavailable on the VIES error %s",
    async (userError) => {
      expect(await answering({ valid: false, userError }).check(request)).toEqual({ outcome: "unavailable" });
    },
  );

  it("treats a number VIES cannot parse as invalid", async () => {
    expect(await answering({ valid: false, userError: "INVALID_INPUT" }).check(request)).toMatchObject({ outcome: "invalid" });
  });

  it("is unavailable when the call fails", async () => {
    const check = viesVatChecker((async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch);

    expect(await check(request)).toEqual({ outcome: "unavailable" });
  });
});
