import type { FetchReferenceRates, PublishedDay } from "../src/billing/exchange-rate";

export function fakeEcb(history: PublishedDay[] | Error) {
  let fetches = 0;
  const fetchReferenceRates: FetchReferenceRates = async () => {
    fetches += 1;
    if (history instanceof Error) throw history;
    return history;
  };
  return {
    fetchReferenceRates,
    get fetches() {
      return fetches;
    },
  };
}

export const unreachableEcb = () => fakeEcb(new Error("The ECB cannot be reached."));
