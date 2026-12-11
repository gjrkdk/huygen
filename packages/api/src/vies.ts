import type { CheckVat, VatCheckResult } from "@huygen/domain";

const officialEndpoint = "https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number";
const timeoutMilliseconds = 15_000;
const answeredErrors = new Set(["VALID", "INVALID", "INVALID_INPUT"]);

interface ViesResponse {
  valid?: boolean;
  requestIdentifier?: string;
  name?: string;
  address?: string;
  userError?: string;
  actionSucceed?: boolean;
}

function presentOrNull(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed && trimmed !== "---" ? trimmed : null;
}

export function viesVatChecker(fetchImplementation: typeof fetch = fetch, endpoint = officialEndpoint): CheckVat {
  return async ({ countryCode, vatNumber, requester }): Promise<VatCheckResult> => {
    try {
      const response = await fetchImplementation(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          countryCode,
          vatNumber,
          ...(requester ? { requesterMemberStateCode: requester.countryCode, requesterNumber: requester.vatNumber } : {}),
        }),
        signal: AbortSignal.timeout(timeoutMilliseconds),
      });
      if (!response.ok) return { outcome: "unavailable" };
      const body = (await response.json()) as ViesResponse;
      if (body.actionSucceed === false || typeof body.valid !== "boolean") return { outcome: "unavailable" };
      const couldNotAnswer = body.userError !== undefined && !answeredErrors.has(body.userError);
      if (couldNotAnswer) return { outcome: "unavailable" };
      return {
        outcome: body.valid ? "valid" : "invalid",
        consultationNumber: presentOrNull(body.requestIdentifier),
        name: presentOrNull(body.name),
        address: presentOrNull(body.address),
      };
    } catch {
      return { outcome: "unavailable" };
    }
  };
}
