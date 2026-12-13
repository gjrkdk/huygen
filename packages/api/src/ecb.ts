import type { FetchReferenceRates, PublishedDay } from "@huygen/domain";

const officialHistory = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml";
const timeoutMilliseconds = 15_000;
const publishedDay = /<Cube\s+time=["'](\d{4}-\d{2}-\d{2})["']\s*>(.*?)<\/Cube>/gs;
const euroRate = /<Cube\s+currency=["']([A-Z]{3})["']\s+rate=["'](\d+(?:\.\d+)?)["']\s*\/>/g;

export function ecbReferenceRates(fetchImplementation: typeof fetch = fetch, url = officialHistory): FetchReferenceRates {
  return async () => {
    const response = await fetchImplementation(url, { signal: AbortSignal.timeout(timeoutMilliseconds) });
    if (!response.ok) throw new Error(`The ECB answered ${response.status}.`);
    const days = publishedDaysIn(await response.text());
    if (days.length === 0) throw new Error("The ECB answered without reference rates.");
    return days;
  };
}

function publishedDaysIn(xml: string): PublishedDay[] {
  return [...xml.matchAll(publishedDay)].map(([, date, rates]) => ({
    date: date!,
    perEuro: Object.fromEntries([...rates!.matchAll(euroRate)].map(([, currency, rate]) => [currency!, rate!])),
  }));
}

export function referenceRatesFrom(
  environment: Readonly<Record<string, string | undefined>>,
  fetchImplementation: typeof fetch = fetch,
): FetchReferenceRates {
  return ecbReferenceRates(fetchImplementation, environment.ECB_URL?.trim() || undefined);
}
