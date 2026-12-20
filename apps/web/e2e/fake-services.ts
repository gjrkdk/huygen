import { createServer, type IncomingMessage } from "node:http";

const port = Number(process.argv[2]);
const ecbHistory = "/ecb/eurofxref-hist-90d.xml";
const ecbState = "/ecb/state";
const firstPublishedDay = "2026-09-14";
const lastPublishedDay = "2026-12-11";
const perEuro = { USD: "1.1652", GBP: "0.8743", JPY: "181.27", SEK: "10.9345" };

let ecbIsUp = false;

const harvestBase = "/harvest/v2";
const harvestToken = "e2e-harvest-token";
const harvestAccountId = "1000";

function harvestTimeEntry(id: number, userId: number, spentDate: string, project: { id: number }, task: { id: number }, hours: number, notes: string) {
  return {
    id,
    spent_date: spentDate,
    user: { id: userId },
    client: { id: 11 },
    project,
    task,
    hours,
    notes,
    is_running: false,
    billable: true,
    billable_rate: project.id === 21 ? 95.5 : 120,
    is_billed: false,
    invoice: null as { id: number; number: string } | null,
  };
}

const harvestTimeEntries = [
  harvestTimeEntry(41, 7, "2026-11-02", { id: 21 }, { id: 31 }, 2.11, "Homepage design"),
  { ...harvestTimeEntry(42, 7, "2026-11-03", { id: 22 }, { id: 31 }, 1.5, "App screens"), is_billed: true, invoice: { id: 51, number: "1001" } },
  harvestTimeEntry(43, 8, "2026-11-03", { id: 22 }, { id: 31 }, 3, "A colleague's work"),
  harvestTimeEntry(44, 7, "2026-11-04", { id: 22 }, { id: 32 }, 0.25, "Planning call"),
  { ...harvestTimeEntry(45, 7, "2026-11-05", { id: 22 }, { id: 31 }, 0.1, "Still running"), is_running: true },
];

function harvestPage(path: string, port: number) {
  const url = new URL(path, `http://localhost:${port}`);
  const route = url.pathname.slice(harvestBase.length);
  const onePage = (key: string, records: unknown[]) => ({ [key]: records, links: { next: null } });
  if (route === "/users/me") return { id: 7, first_name: "Robin", access_roles: ["member"], default_hourly_rate: 95.5 };
  if (route === "/users/me/project_assignments") {
    const assignment = (project: { id: number; name: string }, hourlyRate: number) => ({
      project,
      client: { id: 11, name: "Acme", currency: "EUR" },
      use_default_rates: false,
      hourly_rate: hourlyRate,
      task_assignments: [
        { task: { id: 31, name: "Design" }, billable: true, hourly_rate: null },
        { task: { id: 32, name: "Meetings" }, billable: true, hourly_rate: null },
      ],
    });
    return onePage("project_assignments", [assignment({ id: 21, name: "Website" }, 95.5), assignment({ id: 22, name: "Mobile app" }, 120)]);
  }
  if (route === "/invoices") {
    return onePage("invoices", [
      { id: 51, number: "1001", state: "paid" },
      { id: 52, number: "1002", state: "draft" },
    ]);
  }
  if (route === "/time_entries") {
    const ofUser = harvestTimeEntries.filter((entry) => String(entry.user.id) === url.searchParams.get("user_id"));
    const page = Number(url.searchParams.get("page") ?? "1");
    const next = new URL(url);
    next.searchParams.set("page", String(page + 1));
    return { time_entries: ofUser.slice((page - 1) * 2, page * 2), links: { next: page * 2 < ofUser.length ? next.toString() : null } };
  }
  return undefined;
}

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

const stripeBase = "/stripe";
const stripeSubscriptions = new Map<string, unknown>();

async function stripe(request: IncomingMessage, url: URL) {
  const route = url.pathname.slice(stripeBase.length);
  const subscriptionToKeep = /^\/state\/subscriptions\/([\w-]+)$/.exec(route);
  if (subscriptionToKeep && request.method === "PUT") {
    stripeSubscriptions.set(subscriptionToKeep[1]!, JSON.parse(await bodyOf(request)));
    return { status: 204, body: "" };
  }
  const subscriptionToRead = /^\/v1\/subscriptions\/([\w-]+)$/.exec(route);
  if (subscriptionToRead && request.method === "GET") {
    const subscription = stripeSubscriptions.get(subscriptionToRead[1]!);
    return subscription ? { status: 200, body: JSON.stringify(subscription) } : { status: 404, body: JSON.stringify({ error: { message: "No such subscription" } }) };
  }
  if (route === "/v1/billing_portal/sessions" && request.method === "POST") {
    const form = new URLSearchParams(await bodyOf(request));
    const portal = new URL(`${stripeBase}/portal`, url);
    portal.search = new URLSearchParams({ customer: form.get("customer") ?? "", return_url: form.get("return_url") ?? "" }).toString();
    return { status: 200, body: JSON.stringify({ id: "bps_end_to_end", url: portal.toString() }) };
  }
  if (route === "/portal") {
    return { status: 200, type: "text/html", body: `<h1>Fake Stripe customer portal</h1><p>Customer ${url.searchParams.get("customer")}</p>` };
  }
  return { status: 404, body: JSON.stringify({ error: { message: "Not a fake Stripe route" } }) };
}

createServer(async (request, response) => {
  if (request.url?.startsWith(`${stripeBase}/`)) {
    const { status, type = "application/json", body } = await stripe(request, new URL(request.url, `http://localhost:${port}`));
    response.writeHead(status, { "content-type": type }).end(body);
    return;
  }
  if (request.url?.startsWith(`${harvestBase}/`)) {
    if (request.headers.authorization !== `Bearer ${harvestToken}` || request.headers["harvest-account-id"] !== harvestAccountId) {
      response.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: "invalid_token" }));
      return;
    }
    const page = harvestPage(request.url, port);
    if (page) response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(page));
    else response.writeHead(404).end();
    return;
  }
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
