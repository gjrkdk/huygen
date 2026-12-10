import type { CheckVat, VatCheckRequest, VatCheckResult } from "../src/tracking/vat-check";

export function fakeVatChecker(result: VatCheckResult | Error) {
  const requests: VatCheckRequest[] = [];
  const checkVat: CheckVat = async (request) => {
    requests.push(request);
    if (result instanceof Error) throw result;
    return result;
  };
  return { checkVat, requests };
}

type Checked = Extract<VatCheckResult, { outcome: "valid" | "invalid" }>;

export const validVat: Checked = {
  outcome: "valid",
  consultationNumber: "WAPIAAAAZ1b2c3d4",
  name: "ACME GMBH",
  address: "HAUPTSTRASSE 1\n10115 BERLIN",
};

export const invalidVat: Checked = { outcome: "invalid", consultationNumber: "WAPIAAAAZ9y8x7w6", name: null, address: null };

export const unavailableVat: VatCheckResult = { outcome: "unavailable" };
