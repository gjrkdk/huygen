import { execFileSync } from "node:child_process";
import { createServer as plain } from "node:http";
import { createServer } from "node:https";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { gzipSync } from "node:zlib";
const root = "/home/worker/work/huygen/360/packages/api/src";
const { calendarLinkReader } = await import(`${root}/calendar-link.ts`);
const { isPublicAddress } = await import(`${root}/public-address.ts`);

const pem = execFileSync("openssl", ["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=probe","-addext","subjectAltName=DNS:calendar.test,DNS:other.test","-keyout","-","-out","-"], { encoding: "utf8", stdio: ["ignore","pipe","ignore"] });
const at = pem.indexOf("-----BEGIN CERTIFICATE-----");
const tls = { key: pem.slice(0, at), cert: pem.slice(at) };
setDefaultCACertificates([...getCACertificates("default"), tls.cert]);

const feed = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//probe//EN\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART:20261223T090000Z\r\nSUMMARY:Test\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
const MB = 1024 * 1024;
const sized = (n: number) => { const a = "BEGIN:VCALENDAR\r\nX:", b = "\r\nEND:VCALENDAR\r\n"; return a + "a".repeat(n - a.length - b.length) + b; };
let hits: any[] = [];
const open_ = new Set<any>();
let route: (req: any, res: any) => void = (_q, r) => r.end();
const listen = (host: string, port: number) => new Promise<any>((ok) => { const s = createServer(tls, (q, r) => { hits.push({ on: host, url: q.url, headers: q.headers }); route(q, r); }); s.on("secureConnection", (c) => { open_.add(c); c.on("close", () => open_.delete(c)); }); s.listen(port, host, () => ok(s)); });
const port = (await listen("127.0.0.1", 0)).address().port;
await listen("127.0.0.2", port);
const link = (path = "/c.ics", scheme = "https", host = "calendar.test") => `${scheme}://${host}:${port}${path}`;
const local = async () => [{ address: "127.0.0.1", family: 4 }];
const open = { resolve: local, isAllowed: (a: string) => a === "127.0.0.1" };
const read = calendarLinkReader(open);
const fam = (a: string) => (a.includes(":") ? 6 : 4);
const send = (status: number, body: any = "", headers: any = {}) => (_q: any, r: any) => r.writeHead(status, headers).end(body);
const show = (x: any) => (x.outcome === "calendar" ? `calendar (${x.text.length} bytes)` : x.outcome + (x.reason ? `: ${x.reason}` : ""));

type Row = { name: string; expected: string; got: string; ok: boolean };
async function run(rows: Row[], name: string, expected: string, address: string, answer = send(200, feed), reader = read, extra?: () => [string, boolean]) {
  hits = []; route = answer;
  const t = performance.now();
  const x = await reader(address);
  const ms = Math.round(performance.now() - t);
  let got = show(x), ok = got.startsWith(expected);
  if (extra) { if (name.startsWith("repeat")) await new Promise((f) => setTimeout(f, 200)); const [text, fine] = extra(); got += `; ${text}`; ok &&= fine; }
  rows.push({ name, expected, got: `${got} [${ms} ms]`, ok });
}
const noHit = (): [string, boolean] => [`${hits.length} requests at listener`, hits.length === 0];

const criteria: Record<string, (r: Row[]) => Promise<void>> = {
  async c1(r) {
    for (const s of ["https", "webcal", "WEBCAL"]) await run(r, `${s}://`, "calendar", link("/c.ics", s));
    for (const s of ["http", "ftp", "webcals", "caldav"]) await run(r, `${s}://`, "refused: not_https", link("/c.ics", s), undefined, read, noHit);
    await run(r, "file://", "refused: not_https", "file:///etc/hosts");
    for (const a of ["data:text/calendar,BEGIN:VCALENDAR", "javascript:alert(1)"]) await run(r, a, "refused: not_https", a);
    await run(r, "no scheme", "refused: invalid_address", "calendar.test/c.ics");
  },
  async c2(r) {
    const bad = ["127.0.0.1","127.9.9.9","::1","0:0:0:0:0:0:0:1","10.0.0.5","172.16.5.5","192.168.0.10","169.254.169.254","fe80::1","FE80::ABCD","fec0::1","100.64.0.1","100.127.255.255","fd00::1","fc00::5","0.0.0.0","::","224.0.0.251","ff02::fb","255.255.255.255","::ffff:127.0.0.1","0:0:0:0:0:ffff:7f00:1","::ffff:169.254.169.254","::ffff:192.168.1.1","::127.0.0.1","64:ff9b::127.0.0.1","64:ff9b::a9fe:a9fe","2002:7f00:1::"];
    for (const a of bad) await run(r, `host resolves to ${a} (real rule)`, "refused: not_public", link(), undefined, calendarLinkReader({ resolve: async () => [{ address: a, family: fam(a) }] }), noHit);
    await run(r, "one public + one private address", "refused: not_public", link(), undefined, calendarLinkReader({ resolve: async () => [{ address: "93.184.215.14", family: 4 }, { address: "10.0.0.1", family: 4 }] }), noHit);
    for (const h of ["localhost","localhost.","127.0.0.1","127.1","2130706433","0x7f.1","[::1]","[::ffff:127.0.0.1]","[64:ff9b::7f00:1]","[fe80::1]","169.254.169.254","localtest.me","127.0.0.1.nip.io"])
      await run(r, `host ${h} (real DNS, real rule)`, "refused: not_public", link("/c.ics", "https", h), undefined, calendarLinkReader(), noHit);
    const publics = ["93.184.215.14","172.32.0.1","100.128.0.1","2606:4700:4700::1111","::ffff:93.184.215.14"];
    const wrong = publics.filter((a) => !isPublicAddress(a));
    r.push({ name: `control: public addresses pass the rule (${publics.join(", ")})`, expected: "all public", got: wrong.length ? `refused ${wrong}` : "all public", ok: !wrong.length });
    let n = 0;
    await run(r, "DNS rebinding: 1st lookup 127.0.0.1, 2nd 127.0.0.2", "calendar", link(), undefined, calendarLinkReader({ resolve: async () => [{ address: n++ ? "127.0.0.2" : "127.0.0.1", family: 4 }], isAllowed: () => true }), () => [`lookups=${n}, connected to ${hits.map((h) => h.on)}`, n === 1 && hits.length === 1 && hits[0].on === "127.0.0.1"]);
    await run(r, "control: public feed, webcal, default settings (real DNS + TLS)", "calendar", "webcal://calendar.google.com/calendar/ical/en.dutch%23holiday%40group.v.calendar.google.com/public/basic.ics", undefined, calendarLinkReader());
  },
  async c3(r) {
    const chain = (...to: string[]) => (q: any, res: any) => { const m = /^\/(\d)$/.exec(q.url); if (m && to[+m[1]!]) res.writeHead([301,302,303,307,308][+m[1]!]!, { location: to[+m[1]!] }).end(); else res.writeHead(200).end(feed); };
    const count = (n: number) => (): [string, boolean] => [`${hits.length} requests`, hits.length === n];
    await run(r, "3 redirects (301, 302, 303), other host, webcal", "calendar", link("/0"), chain("/1", link("/2", "https", "other.test"), link("/c.ics", "webcal")), read, count(4));
    await run(r, "4 redirects", "unreachable: too_many_redirects", link("/0"), chain("/1", "/2", "/3", "/c.ics"), read, count(4));
    await run(r, "redirect to http://", "refused: not_https", link("/0"), chain(link("/c.ics", "http")), read, count(1));
    await run(r, "redirect to ftp://", "refused: not_https", link("/0"), chain("ftp://calendar.test/c.ics"), read, count(1));
    for (const to of ["https://10.0.0.1/x", "https://[::1]/x", "https://169.254.169.254/latest", "https://127.0.0.2/x"])
      await run(r, `redirect to ${to}`, "refused: not_public", link("/0"), chain(to), calendarLinkReader({ resolve: async (h: string) => [{ address: h === "calendar.test" ? "127.0.0.1" : h.replace(/[[\]]/g, ""), family: fam(h) }], isAllowed: (a: string) => a === "127.0.0.1" }), count(1));
    await run(r, "relative redirect at 2nd hop to private host", "refused: not_public", link("/0"), chain("/1", "https://other.test/x"), calendarLinkReader({ resolve: async (h: string) => [{ address: h === "calendar.test" ? "127.0.0.1" : "192.168.1.1", family: 4 }], isAllowed: (a: string) => a === "127.0.0.1" }), count(2));
  },
  async c4(r) {
    const secret = (u: string) => u.replace("https://", "https://ada:s3cret@");
    await run(r, "credentials in address and in redirect, server sets cookie", "calendar", secret(link("/0")), (q: any, res: any) => q.url === "/0" ? res.writeHead(302, { location: secret(link("/c.ics")), "set-cookie": "sid=1; Secure" }).end() : res.writeHead(200).end(feed), read,
      () => [`headers sent: ${hits.map((h) => `{${Object.keys(h.headers).join(", ")}}`).join(" then ")}`, hits.length === 2 && hits.every((h) => !h.headers.authorization && !h.headers.cookie)]);
    await run(r, "second read after a cookie was set", "calendar", link("/c.ics"), undefined, read, () => [`cookie=${hits[0]?.headers.cookie ?? "none"}`, !hits[0]?.headers.cookie]);
  },
  async c5(r) {
    const gz = { "content-encoding": "gzip" };
    await run(r, "exactly 5 MB", "calendar", link(), send(200, sized(5 * MB)));
    await run(r, "5 MB + 1 byte", "refused: too_large", link(), send(200, sized(5 * MB + 1)));
    for (const n of [6, 60, 65, 100]) { const z = gzipSync(sized(n * MB)); await run(r, `gzip: ${Math.round(z.length / 1024)} KB compressed, ${n} MB decompressed`, "refused: too_large", link(), send(200, z, gz)); }
    for (const n of [65, 100, 300]) { const z = gzipSync(sized(n * MB)); for (const i of [1, 2, 3]) await run(r, `repeat ${i}: ${n} MB gzip stopped quickly and connection closed`, "refused: too_large", link(), send(200, z, gz), read, (() => { const t = performance.now(); return () => [`${open_.size} connections open after 200 ms`, open_.size === 0 && performance.now() - t < 3000] as [string, boolean]; })()); }
    {
      const z = gzipSync(sized(100 * MB)); hits = []; route = send(200, z, gz);
      const t = performance.now(); const all = await Promise.all(Array.from({ length: 5 }, () => read(link())));
      await new Promise((f) => setTimeout(f, 300));
      r.push({ name: "5 reads of 100 MB gzip at once, then connections left", expected: "all too_large, 0 open", got: `${all.map(show).join(" | ")}; ${open_.size} open [${Math.round(performance.now() - t)} ms]`, ok: all.every((x) => show(x) === "refused: too_large") && open_.size === 0 });
    }
    await run(r, "gzip cut short, HTTP answer complete", "unreachable: failed", link(), send(200, gzipSync(feed).subarray(0, 40), gz));
    await run(r, "body labelled gzip that is not gzip", "unreachable: failed", link(), send(200, "plain", gz));
    await run(r, "Content-Encoding: GZIP, two gzip members over 5 MB", "refused: too_large", link(), send(200, Buffer.concat([gzipSync(sized(3 * MB)), gzipSync(sized(3 * MB))]), { "content-encoding": "GZIP" }));
    await run(r, "gzip of exactly 5 MB", "calendar", link(), send(200, gzipSync(sized(5 * MB)), gz));
    await run(r, "answer that never ends", "refused: too_large", link(), (_q, res) => { res.writeHead(200); const s = () => { while (!res.destroyed && res.write("a".repeat(MB))); res.once("drain", s); }; s(); });
    const within = (lo: number, hi: number, t: number) => (): [string, boolean] => { const ms = performance.now() - t; return [`${(ms / 1000).toFixed(1)} s`, ms >= lo && ms <= hi]; };
    let t = performance.now();
    await run(r, "server never answers (default limit)", "unreachable: too_slow", link(), () => {}, read, within(9900, 11000, t));
    t = performance.now();
    await run(r, "body drips one line per 500 ms", "unreachable: too_slow", link(), (_q, res) => { res.writeHead(200); const i = setInterval(() => res.write("X\r\n"), 500); res.on("close", () => clearInterval(i)); }, read, within(9900, 11000, t));
    t = performance.now();
    await run(r, "3 redirects of 4 s each (total counts)", "unreachable: too_slow", link("/0"), (q, res) => { const n = +q.url.slice(1); setTimeout(() => res.writeHead(302, { location: `/${n + 1}` }).end(), 4000); }, read, within(9900, 11000, t));
  },
  async c6(r) {
    for (const [n, b, ct] of [["HTML page", "<html>Sign in</html>", "text/calendar"], ["JSON", "{}", "text/calendar"], ["empty", "", "text/calendar"], ["truncated calendar", feed.slice(0, 60), "text/calendar"], ["HTML quoting a calendar", `<pre>\n${feed}</pre>`, "text/html"], ["vCard", "BEGIN:VCARD\r\nEND:VCARD\r\n", "text/calendar"]])
      await run(r, `${n}, served as ${ct}`, "refused: not_a_calendar", link(), send(200, b, { "content-type": ct }));
    for (const ct of ["text/plain", "application/octet-stream", "text/html"]) await run(r, `calendar served as ${ct}`, "calendar", link(), send(200, feed, { "content-type": ct }));
    await run(r, "calendar with byte order mark", "calendar", link(), send(200, "\uFEFF" + feed));
  },
  async c7(r) {
    for (const s of [401, 403, 404, 410]) await run(r, `HTTP ${s}`, "stopped_working", link(), send(s));
    for (const s of [204, 400, 429, 500, 502, 503]) await run(r, `HTTP ${s}`, "unreachable: failed", link(), send(s));
    await run(r, "302 without Location", "unreachable: failed", link(), send(302));
    await run(r, "connection reset", "unreachable: failed", link(), (q) => q.socket.destroy());
    await run(r, "connection refused (127.0.0.3)", "unreachable: failed", link(), undefined, calendarLinkReader({ resolve: async () => [{ address: "127.0.0.3", family: 4 }], isAllowed: () => true }));
    await run(r, "certificate for another host", "unreachable: failed", link("/c.ics", "https", "wrong.test"));
    await run(r, "name does not exist (real DNS)", "unreachable: failed", "https://does-not-exist.invalid/c.ics", undefined, calendarLinkReader());
    await run(r, "timeout", "unreachable: too_slow", link(), () => {}, calendarLinkReader({ ...open, timeoutMilliseconds: 500 }));
  },
  async c8(r) {
    const token = "SECRETTOKEN42";
    const out: string[] = [];
    const ow = process.stdout.write, ew = process.stderr.write, cons = { ...console };
    process.stdout.write = process.stderr.write = ((c: any) => (out.push(String(c)), true)) as any;
    for (const m of ["log", "info", "warn", "error", "debug", "trace"] as const) console[m] = (...a: any[]) => void out.push(a.map(String).join(" "));
    const events: string[] = [];
    const note = (e: any) => events.push(String(e));
    for (const e of ["uncaughtException", "unhandledRejection", "warning"] as const) process.on(e, note);
    const all: any[] = [];
    const go = async (a: string, ans = send(200, feed), rd = read) => { route = ans; try { all.push(await rd(a)); } catch (e) { all.push({ thrown: String(e) }); } };
    const p = `/${token}.ics?k=${token}`;
    for (const s of [404, 500]) await go(link(p), send(s));
    await go(link(p), send(200, "<html>"));
    await go(link(p), (q) => q.socket.destroy());
    await go(link(p), send(302, "", { location: `https://${token}[` }));
    await go(link(p), send(200, "not gzip", { "content-encoding": "gzip" }));
    await go(link(p), () => {}, calendarLinkReader({ ...open, timeoutMilliseconds: 200 }));
    await go(`https://${token}.invalid/x`, undefined, calendarLinkReader());
    await go(`https://localhost/${token}`, undefined, calendarLinkReader());
    await go(`http://calendar.test/${token}`); await go(`https://[${token}`); await go(`${token}`);
    await new Promise((f) => setTimeout(f, 500));
    process.stdout.write = ow; process.stderr.write = ew; Object.assign(console, cons);
    for (const e of ["uncaughtException", "unhandledRejection", "warning"] as const) process.off(e, note);
    const clean = (s: string) => !s.toLowerCase().includes(token.toLowerCase());
    const add = (name: string, expected: string, got: string, ok: boolean) => r.push({ name, expected, got, ok });
    add(`${all.length} failing reads of an address with a secret token: results`, "no token, nothing thrown", all.map((x) => x.thrown ? `THROWN ${x.thrown}` : show(x)).join(" | "), all.every((x) => !x.thrown && clean(JSON.stringify(x))));
    add("stdout, stderr, console", "no token", `${out.length} writes`, clean(out.join("")));
    add("uncaught exceptions, rejections, warnings", "none with token", events.join(" | ") || "none", clean(events.join("")));
  },
};

const page = `<!doctype html><meta charset=utf-8><style>body{font:13px system-ui;margin:20px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:2px 6px;text-align:left;vertical-align:top;word-break:break-word}.ok{color:#070;font-weight:bold}.no{color:#b00;font-weight:bold}pre{font-size:11px}</style><h2 id=t></h2><button id=b>Run</button> <span id=s></span><table id=r></table><script>
const id=location.pathname.slice(1),q=new URLSearchParams(location.search);t.textContent=q.get('t');let i;
b.onclick=async()=>{const n=Date.now();i=setInterval(()=>s.textContent='running '+((Date.now()-n)/1000).toFixed(1)+' s',100);const d=await(await fetch('/run/'+id)).json();clearInterval(i);
r.innerHTML='<tr><th>case<th>expected<th>got<th></tr>';for(const x of d){const tr=r.insertRow();for(const v of [x.name,x.expected,x.got])tr.insertCell().textContent=v;const c=tr.insertCell();c.textContent=x.ok?'PASS':'FAIL';c.className=x.ok?'ok':'no'}
s.textContent=d.filter(x=>x.ok).length+' / '+d.length+' passed';s.className=d.every(x=>x.ok)?'ok':'no';s.id='done'}</script>`;

const results: Record<string, Row[]> = {};
plain(async (q, res) => {
  const m = /^\/run\/(c\d)$/.exec(q.url!);
  if (!m) return void res.writeHead(200, { "content-type": "text/html" }).end(page);
  const rows: Row[] = [];
  try { await criteria[m[1]!]!(rows); } catch (e) { rows.push({ name: "harness", expected: "", got: String(e), ok: false }); }
  results[m[1]!] = rows;
  res.end(JSON.stringify(rows));
}).listen(4555, "127.0.0.1", () => console.log("ready"));
