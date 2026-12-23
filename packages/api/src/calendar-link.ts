import type { CalendarLinkFailure, CalendarLinkReading, CalendarLinkRefusal, ReadCalendarLink } from "@huygen/domain";
import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import { get } from "node:https";
import { PassThrough } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { isPublicAddress } from "./public-address";

const mostRedirects = 3;
const mostBytes = 5 * 1024 * 1024;
const defaultTimeoutMilliseconds = 10_000;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const stoppedWorkingStatuses = new Set([401, 403, 404, 410]);
const webcalScheme = /^webcal:\/\//i;
const calendarStart = /^\s*BEGIN:VCALENDAR\s/i;
const calendarEnd = /^END:VCALENDAR\s*$/im;

interface CalendarLinkReaderOptions {
  resolve?: (host: string) => Promise<LookupAddress[]>;
  isAllowed?: (address: string) => boolean;
  timeoutMilliseconds?: number;
}

function refused(reason: CalendarLinkRefusal): CalendarLinkReading {
  return { outcome: "refused", reason };
}

function unreachable(reason: CalendarLinkFailure): CalendarLinkReading {
  return { outcome: "unreachable", reason };
}

function resolveHost(host: string) {
  return lookup(host, { all: true });
}

function parsedAddress(address: string, base?: URL) {
  const secured = address.trim().replace(webcalScheme, "https://");
  return URL.canParse(secured, base?.href) ? new URL(secured, base) : null;
}

function hostOf(url: URL) {
  return url.hostname.replace(/^\[|\]$/g, "");
}

function answerOf(url: URL, checkedAddresses: LookupAddress[], signal: AbortSignal) {
  return new Promise<IncomingMessage>((answered, failed) => {
    get(
      {
        hostname: hostOf(url),
        port: url.port,
        path: `${url.pathname}${url.search}`,
        headers: { accept: "text/calendar, */*", "accept-encoding": "gzip", "user-agent": "Huygen" },
        agent: false,
        lookup: (_host, { all }, found) => {
          const [first] = checkedAddresses;
          if (all) found(null, checkedAddresses);
          else found(null, first!.address, first!.family);
        },
        signal,
      },
      answered,
    ).on("error", failed);
  });
}

async function textWithinLimit(answer: IncomingMessage, signal: AbortSignal) {
  const compressed = answer.headers["content-encoding"]?.toLowerCase() === "gzip";
  const chunks: Buffer[] = [];
  let bytes = 0;
  await pipeline(
    answer,
    compressed ? createGunzip() : new PassThrough(),
    async (decompressed: AsyncIterable<Buffer>) => {
      for await (const chunk of decompressed) {
        bytes += chunk.length;
        if (bytes > mostBytes) return;
        chunks.push(chunk);
      }
    },
    { signal },
  ).catch((problem: unknown) => {
    if (bytes <= mostBytes) throw problem;
  });
  return bytes > mostBytes ? null : new TextDecoder().decode(Buffer.concat(chunks));
}

async function calendarIn(answer: IncomingMessage, signal: AbortSignal): Promise<CalendarLinkReading> {
  const text = await textWithinLimit(answer, signal);
  if (text === null) return refused("too_large");
  return calendarStart.test(text) && calendarEnd.test(text) ? { outcome: "calendar", text } : refused("not_a_calendar");
}

function rejectionAt(signal: AbortSignal) {
  return new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

export function calendarLinkReader({
  resolve = resolveHost,
  isAllowed = isPublicAddress,
  timeoutMilliseconds = defaultTimeoutMilliseconds,
}: CalendarLinkReaderOptions = {}): ReadCalendarLink {
  async function follow(url: URL | null, redirectsLeft: number, signal: AbortSignal): Promise<CalendarLinkReading> {
    if (!url) return refused("invalid_address");
    if (url.protocol !== "https:") return refused("not_https");
    const addresses = await resolve(hostOf(url));
    if (!addresses.every(({ address }) => isAllowed(address))) return refused("not_public");

    const answer = await answerOf(url, addresses, signal);
    const status = answer.statusCode!;
    if (status === 200) return calendarIn(answer, signal);
    answer.destroy();
    if (stoppedWorkingStatuses.has(status)) return { outcome: "stopped_working" };
    const { location } = answer.headers;
    if (!redirectStatuses.has(status) || !location) return unreachable("failed");
    if (redirectsLeft === 0) return unreachable("too_many_redirects");
    return follow(parsedAddress(location, url), redirectsLeft - 1, signal);
  }

  return async (address) => {
    const signal = AbortSignal.timeout(timeoutMilliseconds);
    return Promise.race([follow(parsedAddress(address), mostRedirects, signal), rejectionAt(signal)]).catch(() =>
      unreachable(signal.aborted ? "too_slow" : "failed"),
    );
  };
}
