const http = require("node:http");
const state = { sub: null, portalCalls: [] };
const base = "http://localhost:4010";
function subscriptionJson(s) {
  return {
    id: s.id, object: "subscription", cancel_at: s.cancelAt ?? null, cancel_at_period_end: s.cancelAtPeriodEnd ?? false,
    currency: "eur", customer: s.customer, status: s.status,
    metadata: { workspace_id: s.workspaceId },
    items: { object: "list", data: [{ id: "si_1", quantity: s.quantity ?? 1, current_period_end: s.periodEnd,
      price: { id: "price_monthly", currency: "eur", unit_amount: 900, recurring: { interval: "month", interval_count: 1 } } }] },
  };
}
http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const url = new URL(req.url, base);
    const json = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (url.pathname === "/__set" && req.method === "POST") { state.sub = JSON.parse(body); return json({ ok: true }); }
    if (url.pathname === "/__calls") return json(state.portalCalls);
    if (url.pathname === "/v1/billing_portal/sessions" && req.method === "POST") {
      const form = Object.fromEntries(new URLSearchParams(body));
      state.portalCalls.push({ authorization: req.headers.authorization ? "Bearer <redacted>" : null, ...form });
      return json({ url: `${base}/portal?customer=${encodeURIComponent(form.customer)}&return=${encodeURIComponent(form.return_url)}` });
    }
    if (url.pathname.startsWith("/v1/subscriptions/") && req.method === "GET") {
      if (!state.sub) return json({ error: { message: "no such subscription" } }, 404);
      return json(subscriptionJson(state.sub));
    }
    if (url.pathname === "/portal") {
      const ret = url.searchParams.get("return");
      res.writeHead(200, { "content-type": "text/html" });
      return res.end(`<!doctype html><title>Fake Stripe portal</title><body style="font-family:sans-serif;padding:40px"><h1>Fake Stripe customer portal</h1><p>Customer: ${url.searchParams.get("customer")}</p><a href="${ret}">Return to Huygen</a></body>`);
    }
    json({ error: { message: "unhandled " + req.url } }, 404);
  });
}).listen(4010, () => console.log("fake stripe on 4010"));
