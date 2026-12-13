import { createServer, type IncomingMessage } from "node:http";

const port = Number(process.argv[2]);
const ecbHistory = "/ecb/eurofxref-hist-90d.xml";
const ecbState = "/ecb/state";
const firstPublishedDay = "2026-09-14";
const lastPublishedDay = "2026-12-11";
const perEuro = { USD: "1.1652", GBP: "0.8743", JPY: "181.27", SEK: "10.9345" };

let ecbIsUp = false;

function weekdaysFrom(first: string, last: string) {
  const days: string[] = [];
  for (let day = new Date(`${last}T00:00:00Z`); day >= new Date(`${first}T00:00:00Z`); day.setUTCDate(day.getUTCDate() - 1)) {
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) days.push(day.toISOString().slice(0, 10));
  }
  return days;
}

function historyXml() {
  const rates = Object.entries(perEuro)
    .map(([currency, rate]) => `<Cube currency='${currency}' rate='${rate}'/>`)
    .join("");
  const days = weekdaysFrom(firstPublishedDay, lastPublishedDay)
    .map((date) => `<Cube time='${date}'>${rates}</Cube>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gesmes:Envelope><Cube>\n${days}\n</Cube></gesmes:Envelope>`;
}

function bodyOf(request: IncomingMessage) {
  return new Promise<string>((resolve) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString()));
    request.on("end", () => resolve(body));
  });
}

createServer(async (request, response) => {
  if (request.url === ecbHistory) {
    if (ecbIsUp) response.writeHead(200, { "content-type": "text/xml" }).end(historyXml());
    else response.writeHead(503).end("fake ECB that is down");
    return;
  }
  if (request.url === ecbState && request.method === "PUT") {
    ecbIsUp = (await bodyOf(request)) === "up";
    response.writeHead(204).end();
    return;
  }
  if (request.method !== "POST") {
    response.writeHead(200).end("fake VIES");
    return;
  }
  const { countryCode, vatNumber } = JSON.parse(await bodyOf(request)) as { countryCode: string; vatNumber: string };
  response.writeHead(200, { "content-type": "application/json" }).end(
    JSON.stringify({
      countryCode,
      vatNumber,
      valid: true,
      requestIdentifier: `WAPI${countryCode}${vatNumber}`,
      name: "ACME GMBH",
      address: "FRIEDRICHSTRASSE 1\n10117 BERLIN",
    }),
  );
}).listen(port);
