import { createServer } from "node:http";

const port = Number(process.argv[2]);

createServer((request, response) => {
  if (request.method !== "POST") {
    response.writeHead(200).end("fake VIES");
    return;
  }
  let body = "";
  request.on("data", (chunk: Buffer) => (body += chunk.toString()));
  request.on("end", () => {
    const { countryCode, vatNumber } = JSON.parse(body) as { countryCode: string; vatNumber: string };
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
  });
}).listen(port);
