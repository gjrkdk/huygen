import { createServer } from "node:http";
const log = { sessions: [], reads: [], requests: [] };
let subscription = null;
let readDelayOnce = 0;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  let body = "";
  for await (const chunk of req) body += chunk;
  const send = (status, data, type = "application/json") => { res.writeHead(status, { "content-type": type }); res.end(typeof data === "string" ? data : JSON.stringify(data)); };
  if (url.pathname.startsWith("/__")) {
    if (url.pathname === "/__log") return send(200, log);
    if (url.pathname === "/__subscription") { subscription = JSON.parse(body); return send(200, { ok: true }); }
    if (url.pathname === "/__delay") { readDelayOnce = Number(url.searchParams.get("ms")); return send(200, { ok: true }); }
  }
  if (url.pathname.startsWith("/pay/")) return send(200, `<!doctype html><title>Stripe Checkout (stand-in)</title><body style="font-family:sans-serif;padding:3rem"><h1>Stripe Checkout (local stand-in, not Stripe)</h1><p>Session ${url.pathname.slice(5)}</p><p>Authorization header and card entry are not simulated.</p></body>`, "text/html");
  log.requests.push(`${req.method} ${url.pathname}`);
  if (req.method === "POST" && url.pathname === "/v1/checkout/sessions") {
    const form = Object.fromEntries(new URLSearchParams(body));
    log.sessions.push({ authorization: req.headers.authorization ? "present" : "missing", form });
    const id = `cs_test_${log.sessions.length}`;
    return send(200, { id, object: "checkout.session", url: `http://localhost:4010/pay/${id}` });
  }
  const m = /^\/v1\/subscriptions\/([^/]+)$/.exec(url.pathname);
  if (req.method === "GET" && m) {
    log.reads.push({ id: m[1], expand: url.searchParams.getAll("expand[]") });
    const snapshot = JSON.stringify(subscription);
    if (readDelayOnce) { const ms = readDelayOnce; readDelayOnce = 0; await new Promise((r) => setTimeout(r, ms)); }
    return subscription ? send(200, JSON.parse(snapshot)) : send(404, { error: { message: "no such subscription" } });
  }
  send(404, { error: { message: "not found" } });
});
server.listen(4010, () => console.log("fake stripe on 4010"));
