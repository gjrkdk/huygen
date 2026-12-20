import { appendFileSync, existsSync } from "node:fs";
const dir = process.env.FAKE_DIR;
const real = globalThis.fetch;
const day = 24 * 3600 * 1000;
function events() {
  const base = new Date(); base.setUTCHours(0, 0, 0, 0);
  const at = (h, m) => new Date(base.getTime() - day + (h * 60 + m) * 60000).toISOString().replace(".000Z", "");
  return [
    { id: "ws-1", summary: "Acme workshop", start: { dateTime: at(10, 0) + "Z" }, end: { dateTime: at(11, 30) + "Z" } },
    { id: "su-2", summary: "Standup", start: { dateTime: at(13, 0) + "Z" }, end: { dateTime: at(13, 15) + "Z" } },
  ];
}
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith("https://oauth2.googleapis.com/revoke")) {
    const token = new URLSearchParams(String(init?.body)).get("token");
    const down = existsSync(`${dir}/google-down`);
    appendFileSync(`${dir}/calls.log`, `${new Date().toISOString()} POST ${url} token=${token} -> ${down ? "UNREACHABLE" : "200"}\n`);
    if (down) throw new TypeError("fetch failed");
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }
  if (url.startsWith("https://www.googleapis.com/calendar/")) {
    appendFileSync(`${dir}/calls.log`, `${new Date().toISOString()} GET ${url.split("?")[0]}\n`);
    return new Response(JSON.stringify({ items: events() }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (url.startsWith("https://graph.microsoft.com/") || url.startsWith("https://login.microsoftonline.com/") || url.startsWith("https://oauth2.googleapis.com/")) {
    appendFileSync(`${dir}/calls.log`, `${new Date().toISOString()} OTHER ${url.split("?")[0]}\n`);
    return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { "content-type": "application/json" } });
  }
  return real(input, init);
};
