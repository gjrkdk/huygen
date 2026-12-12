import { describe, expect, it } from "vitest";
import { ecbReferenceRates } from "../src/ecb";

const history = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
  <gesmes:subject>Reference rates</gesmes:subject>
  <gesmes:Sender><gesmes:name>European Central Bank</gesmes:name></gesmes:Sender>
  <Cube>
    <Cube time="2026-12-11"><Cube currency="USD" rate="1.082"/><Cube currency="JPY" rate="174.42"/></Cube>
    <Cube time='2026-12-10'><Cube currency='USD' rate='1.0794'/><Cube currency='JPY' rate='173.9'/></Cube>
  </Cube>
</gesmes:Envelope>`;

function answering(body: string, status = 200) {
  const urls: string[] = [];
  const fetchImplementation = (async (url: string) => {
    urls.push(url);
    return new Response(body, { status });
  }) as unknown as typeof fetch;
  return { fetchImplementation, urls };
}

describe("ecbReferenceRates", () => {
  it("reads every published day of the history with its euro rates", async () => {
    const ecb = answering(history);

    expect(await ecbReferenceRates(ecb.fetchImplementation)()).toEqual([
      { date: "2026-12-11", perEuro: { USD: "1.082", JPY: "174.42" } },
      { date: "2026-12-10", perEuro: { USD: "1.0794", JPY: "173.9" } },
    ]);
  });

  it("asks the ECB for its 90 day history unless it is given another address", async () => {
    const official = answering(history);
    const elsewhere = answering(history);

    await ecbReferenceRates(official.fetchImplementation)();
    await ecbReferenceRates(elsewhere.fetchImplementation, "http://localhost:3199/eurofxref-hist-90d.xml")();

    expect(official.urls).toEqual(["https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml"]);
    expect(elsewhere.urls).toEqual(["http://localhost:3199/eurofxref-hist-90d.xml"]);
  });

  it("fails when the ECB answers with an error or without rates", async () => {
    await expect(ecbReferenceRates(answering(history, 503).fetchImplementation)()).rejects.toThrow();
    await expect(ecbReferenceRates(answering("<html>Maintenance</html>").fetchImplementation)()).rejects.toThrow();
  });
});
