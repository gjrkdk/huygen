import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { calendarLinkReader } from "../src/calendar-link";
import { isPublicAddress } from "../src/public-address";
import { startSecureListener } from "./secure-listener";

const feed = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Apple Inc.//iCloud//EN", "X-WR-CALNAME:Werk", "END:VCALENDAR", ""].join("\r\n");

type Answer = (response: ServerResponse, request: IncomingMessage) => void;

let answers: Record<string, Answer> = {};
let asked: IncomingMessage[] = [];
let listener: Awaited<ReturnType<typeof startSecureListener>>;

beforeAll(async () => {
  listener = await startSecureListener((request, response) => {
    asked.push(request);
    const answer = answers[request.url!];
    if (answer) answer(response, request);
    else response.writeHead(500).end();
  });
});

afterAll(() => listener.close());

beforeEach(() => {
  answers = {};
  asked = [];
});

function linkTo(path: string, { scheme = "https", host = "calendar.example" } = {}) {
  return `${scheme}://${host}:${listener.port}${path}`;
}

async function toListener() {
  return [{ address: "127.0.0.1", family: 4 }];
}

const megabyte = 1024 * 1024;

function feedOf(bytes: number) {
  const start = "BEGIN:VCALENDAR\r\nX-FILLER:";
  const end = "\r\nEND:VCALENDAR\r\n";
  return `${start}${"a".repeat(bytes - start.length - end.length)}${end}`;
}

const read = calendarLinkReader({ resolve: toListener, isAllowed: () => true });

function serving(body: string | Buffer, headers: Record<string, string> = { "content-type": "text/calendar; charset=UTF-8" }): Answer {
  return (response) => response.writeHead(200, headers).end(body);
}

describe("reading a calendar link", () => {
  it.each(["https", "webcal", "WebCal"])("gives the text of the calendar at a %s address", async (scheme) => {
    answers["/work.ics?key=1"] = serving(feed);

    expect(await read(linkTo("/work.ics?key=1", { scheme }))).toEqual({ outcome: "calendar", text: feed });
  });

  it("carries no credentials and no cookies, also not after a redirect that sets one", async () => {
    answers["/start"] = (response) => response.writeHead(302, { location: linkTo("/work.ics").replace("https://", "https://ada:secret@"), "set-cookie": "session=1" }).end();
    answers["/work.ics"] = serving(feed);

    expect(await read(linkTo("/start").replace("https://", "https://ada:secret@"))).toEqual({ outcome: "calendar", text: feed });
    expect(asked).toHaveLength(2);
    for (const { headers } of asked) {
      expect(headers).not.toHaveProperty("authorization");
      expect(headers).not.toHaveProperty("cookie");
    }
  });

  it.each(["http", "ftp", "file", "caldav"])("refuses an address that starts with %s://", async (scheme) => {
    expect(await read(`${scheme}://calendar.example/work.ics`)).toEqual({ outcome: "refused", reason: "not_https" });
    expect(asked).toEqual([]);
  });

  it.each(["", "my calendar", "https://", "calendar.example/work.ics"])("refuses %j, which is not an address", async (address) => {
    expect(await read(address)).toEqual({ outcome: "refused", reason: "invalid_address" });
  });
});

describe("the answer to a calendar link", () => {
  it("is a calendar when it is served as plain text", async () => {
    answers["/work.ics"] = serving(feed, { "content-type": "text/plain" });

    expect(await read(linkTo("/work.ics"))).toEqual({ outcome: "calendar", text: feed });
  });

  it("is a calendar when it starts with a byte order mark", async () => {
    answers["/work.ics"] = serving(`\uFEFF${feed}`);

    expect(await read(linkTo("/work.ics"))).toEqual({ outcome: "calendar", text: feed });
  });

  it.each([
    ["a page", "<!doctype html><title>Sign in</title>"],
    ["a page that quotes a calendar", `<pre>\n${feed}</pre>`],
    ["nothing", ""],
    ["the first half of a calendar", feed.slice(0, 40)],
  ])("is refused when it is %s, whatever its content type says", async (_what, body) => {
    answers["/work.ics"] = serving(body);

    expect(await read(linkTo("/work.ics"))).toEqual({ outcome: "refused", reason: "not_a_calendar" });
  });

  it.each([401, 403, 404, 410])("is a link that stopped working at %i", async (status) => {
    answers["/work.ics"] = (response) => response.writeHead(status).end(feed);

    expect(await read(linkTo("/work.ics"))).toEqual({ outcome: "stopped_working" });
  });

  it.each([304, 400, 429, 500, 503])("is a calendar that could not be reached at %i", async (status) => {
    answers["/work.ics"] = (response) => response.writeHead(status).end();

    expect(await read(linkTo("/work.ics"))).toEqual({ outcome: "unreachable", reason: "failed" });
  });

  it.each([
    ["", feed, {}],
    [" halfway its compression", gzipSync(feedOf(megabyte)).subarray(0, 500), { "content-encoding": "gzip" }],
  ])("is a calendar that could not be reached when it breaks off%s", async (_where, start, headers) => {
    answers["/work.ics"] = (response) => {
      response.writeHead(200, { ...headers, "content-length": "1000000" });
      response.write(start, () => response.destroy());
    };

    expect(await read(linkTo("/work.ics"))).toEqual({ outcome: "unreachable", reason: "failed" });
  });

  it("is a calendar that could not be reached when its compression is broken", async () => {
    const broken = gzipSync(randomBytes(megabyte));
    broken.fill(0xff, 1000, 2000);
    answers["/work.ics"] = serving(broken, { "content-type": "text/calendar", "content-encoding": "gzip" });

    expect(await read(linkTo("/work.ics"))).toEqual({ outcome: "unreachable", reason: "failed" });
  });
});

describe("a host that gives no answer", () => {
  it("is a calendar that could not be reached when the connection is refused", async () => {
    const closed = calendarLinkReader({ resolve: async () => [{ address: "127.0.0.2", family: 4 }], isAllowed: () => true });

    expect(await closed(linkTo("/work.ics"))).toEqual({ outcome: "unreachable", reason: "failed" });
  });

  it("is a calendar that could not be reached when its name does not resolve", async () => {
    const unknown = calendarLinkReader({ resolve: () => Promise.reject(new Error("getaddrinfo ENOTFOUND calendar.example")), isAllowed: () => true });

    expect(await unknown(linkTo("/work.ics"))).toEqual({ outcome: "unreachable", reason: "failed" });
  });

  it("is a calendar that could not be reached when its certificate is for another host", async () => {
    answers["/work.ics"] = serving(feed);

    expect(await read(linkTo("/work.ics", { host: "other.example" }))).toEqual({ outcome: "unreachable", reason: "failed" });
    expect(asked).toEqual([]);
  });
});

describe("redirects of a calendar link", () => {
  function redirecting(...targets: string[]) {
    targets.forEach((location, index) => {
      answers[`/${index}`] = (response) => response.writeHead([301, 302, 303, 307, 308][index]!, { location }).end("Moved");
    });
    answers["/work.ics"] = serving(feed);
  }

  it("are followed up to 3 times, to another host and to a relative address", async () => {
    redirecting("/1", linkTo("/2", { host: "elsewhere.example" }), linkTo("/work.ics", { scheme: "webcal" }));

    expect(await read(linkTo("/0"))).toEqual({ outcome: "calendar", text: feed });
    expect(asked.map(({ url, headers }) => [url, headers.host])).toEqual([
      ["/0", `calendar.example:${listener.port}`],
      ["/1", `calendar.example:${listener.port}`],
      ["/2", `elsewhere.example:${listener.port}`],
      ["/work.ics", `calendar.example:${listener.port}`],
    ]);
  });

  it("are not followed a fourth time", async () => {
    redirecting("/1", "/2", "/3", "/work.ics");

    expect(await read(linkTo("/0"))).toEqual({ outcome: "unreachable", reason: "too_many_redirects" });
    expect(asked.map(({ url }) => url)).toEqual(["/0", "/1", "/2", "/3"]);
  });

  it("are refused to http", async () => {
    redirecting(linkTo("/work.ics", { scheme: "http" }));

    expect(await read(linkTo("/0"))).toEqual({ outcome: "refused", reason: "not_https" });
  });

  it("are refused to a host that resolves to an address that is not allowed", async () => {
    redirecting(linkTo("/work.ics", { host: "elsewhere.example" }));
    const guarded = calendarLinkReader({
      resolve: async (host) => [{ address: host === "elsewhere.example" ? "10.0.0.1" : "127.0.0.1", family: 4 }],
      isAllowed: (address) => address === "127.0.0.1",
    });

    expect(await guarded(linkTo("/0"))).toEqual({ outcome: "refused", reason: "not_public" });
    expect(asked.map(({ url }) => url)).toEqual(["/0"]);
  });
});

describe("the limits of reading a calendar link", () => {
  it("accept 5 MB and refuse a byte more", async () => {
    answers["/most.ics"] = serving(feedOf(5 * megabyte));
    answers["/more.ics"] = serving(feedOf(5 * megabyte + 1));

    expect(await read(linkTo("/most.ics"))).toMatchObject({ outcome: "calendar" });
    expect(await read(linkTo("/more.ics"))).toEqual({ outcome: "refused", reason: "too_large" });
  });

  it("count the size after decompression", async () => {
    const compressed = { "content-type": "text/calendar", "content-encoding": "gzip" };
    answers["/work.ics"] = serving(gzipSync(feed), compressed);
    answers["/more.ics"] = serving(gzipSync(feedOf(5 * megabyte + 1)), compressed);

    expect(await read(linkTo("/work.ics"))).toEqual({ outcome: "calendar", text: feed });
    expect(await read(linkTo("/more.ics"))).toEqual({ outcome: "refused", reason: "too_large" });
    expect(asked[0]!.headers["accept-encoding"]).toBe("gzip");
  });

  it("stop a small answer that decompresses to far more", async () => {
    answers["/work.ics"] = serving(gzipSync(feedOf(100 * megabyte)), { "content-type": "text/calendar", "content-encoding": "gzip" });

    expect(await read(linkTo("/work.ics"))).toEqual({ outcome: "refused", reason: "too_large" });
  });

  it("stop an answer that never ends", async () => {
    answers["/endless.ics"] = (response) => {
      response.writeHead(200);
      const send = () => {
        while (!response.destroyed && response.write("a".repeat(megabyte)));
        response.once("drain", send);
      };
      send();
    };

    expect(await read(linkTo("/endless.ics"))).toEqual({ outcome: "refused", reason: "too_large" });
  });

  const hurried = { resolve: toListener, isAllowed: () => true, timeoutMilliseconds: 300 };
  const tooSlow = { outcome: "unreachable", reason: "too_slow" };

  it("stop at a host that does not answer in time", async () => {
    answers["/work.ics"] = () => {};

    expect(await calendarLinkReader(hurried)(linkTo("/work.ics"))).toEqual(tooSlow);
  });

  it("stop at a name that does not resolve in time", async () => {
    expect(await calendarLinkReader({ ...hurried, resolve: () => new Promise(() => {}) })(linkTo("/work.ics"))).toEqual(tooSlow);
  });

  it("stop at an answer that keeps coming slowly", async () => {
    answers["/work.ics"] = (response) => {
      response.writeHead(200);
      const drip = setInterval(() => response.write("BEGIN:VEVENT\r\n"), 50);
      response.on("close", () => clearInterval(drip));
    };

    expect(await calendarLinkReader(hurried)(linkTo("/work.ics"))).toEqual(tooSlow);
  });

  it("count the time over all redirects together", async () => {
    for (const [from, to] of [["/0", "/1"], ["/1", "/2"], ["/2", "/work.ics"]] as const) {
      answers[from] = (response) => setTimeout(() => response.writeHead(302, { location: to }).end(), 150);
    }
    answers["/work.ics"] = serving(feed);

    expect(await calendarLinkReader(hurried)(linkTo("/0"))).toEqual(tooSlow);
  });

  it("are 10 seconds when nothing else is asked", async () => {
    answers["/work.ics"] = () => {};
    const start = performance.now();

    expect(await read(linkTo("/work.ics"))).toEqual(tooSlow);
    expect(performance.now() - start).toBeGreaterThan(9_500);
    expect(performance.now() - start).toBeLessThan(15_000);
  });
});

describe("addresses that are not public", () => {
  const refused = { outcome: "refused", reason: "not_public" };

  it.each([
    ["loopback", "127.0.0.1"],
    ["loopback", "127.255.0.9"],
    ["loopback", "::1"],
    ["private", "10.1.2.3"],
    ["private", "172.16.0.1"],
    ["private", "172.31.255.254"],
    ["private", "192.168.1.1"],
    ["link-local", "169.254.169.254"],
    ["link-local", "fe80::1"],
    ["link-local with a zone", "fe80::1%eth0"],
    ["carrier-grade NAT", "100.64.0.1"],
    ["carrier-grade NAT", "100.127.255.254"],
    ["unique local", "fd12:3456:789a::1"],
    ["unique local", "fc00::1"],
    ["unspecified", "0.0.0.0"],
    ["unspecified", "::"],
    ["multicast", "224.0.0.1"],
    ["multicast", "239.255.255.250"],
    ["multicast", "ff02::1"],
    ["broadcast", "255.255.255.255"],
    ["IPv4 mapped", "::ffff:127.0.0.1"],
    ["IPv4 mapped", "::ffff:a00:1"],
    ["IPv4 compatible", "::10.0.0.1"],
    ["IPv4 translated", "::ffff:0:10.0.0.1"],
    ["NAT64", "64:ff9b::192.168.1.1"],
    ["local NAT64", "64:ff9b:1::10.0.0.1"],
    ["6to4", "2002:a00:1::1"],
    ["Teredo", "2001:0:4136:e378:8000:63bf:f5ff:fffe"],
  ])("refuse a host that resolves to a %s address, %s", async (_kind, address) => {
    const guarded = calendarLinkReader({ resolve: async () => [{ address, family: address.includes(":") ? 6 : 4 }] });

    expect(await guarded(linkTo("/work.ics"))).toEqual(refused);
    expect(asked).toEqual([]);
  });

  it("refuse a host when only one of the addresses it resolves to is not public", async () => {
    const guarded = calendarLinkReader({
      resolve: async () => [
        { address: "17.248.1.1", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ],
    });

    expect(await guarded(linkTo("/work.ics"))).toEqual(refused);
  });

  it.each(["localhost", "127.0.0.1", "127.1", "2130706433", "0x7f000001", "0177.0.0.1", "[::1]", "[::ffff:127.0.0.1]", "0.0.0.0"])(
    "refuse the host %s with the real lookup",
    async (host) => {
      expect(await calendarLinkReader()(linkTo("/work.ics", { host }))).toEqual(refused);
      expect(asked).toEqual([]);
    },
  );

  it.each(["17.248.1.1", "172.32.0.1", "100.128.0.1", "2620:149:a44::1", "2a01:b740:a42::1", "::ffff:17.248.1.1", "64:ff9b::17.248.1.1"])(
    "do not include %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it("cannot be reached by a name that resolves differently after the check", async () => {
    answers["/work.ics"] = serving(feed);
    const resolved: string[] = [];
    const checked: string[] = [];
    const rebinding = calendarLinkReader({
      resolve: async (host) => {
        resolved.push(host);
        return [{ address: resolved.length === 1 ? "127.0.0.1" : "127.0.0.2", family: 4 }];
      },
      isAllowed: (address) => {
        checked.push(address);
        return true;
      },
    });

    expect(await rebinding(linkTo("/work.ics"))).toEqual({ outcome: "calendar", text: feed });
    expect(resolved).toEqual(["calendar.example"]);
    expect(checked).toEqual(["127.0.0.1"]);
  });
});

describe("the address of a calendar link", () => {
  it("is in no log and in no answer, whatever goes wrong", async () => {
    const written: unknown[] = [];
    const spies = [
      ...(["log", "info", "warn", "error", "debug"] as const).map((method) => vi.spyOn(console, method).mockImplementation((...values) => void written.push(...values))),
      ...[process.stdout, process.stderr].map((stream) => vi.spyOn(stream, "write").mockImplementation((chunk) => written.push(chunk) > 0)),
    ];
    answers["/token-gone"] = (response) => response.writeHead(404).end();
    answers["/token-page"] = serving("<html>");
    answers["/token-broken"] = (response) => response.destroy();
    answers["/token-lost"] = (response) => response.writeHead(302, { location: "https://token[" }).end();

    const readings = [];
    for (const path of ["/token-gone", "/token-page", "/token-broken", "/token-lost"]) readings.push(await read(linkTo(path)));
    readings.push(await read("http://token.example"), await read("token"), await calendarLinkReader()("https://localhost/token"));
    spies.forEach((spy) => spy.mockRestore());

    expect(readings.map(({ outcome }) => outcome)).toEqual(["stopped_working", "refused", "unreachable", "refused", "refused", "refused", "refused"]);
    expect(JSON.stringify(readings)).not.toContain("token");
    expect(written.map(String).join("\n")).not.toContain("token");
  });
});
