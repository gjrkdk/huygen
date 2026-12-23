import { readFileSync, writeFileSync } from "node:fs";
const root = "/home/worker/work/huygen/361/packages/api";
const { readCalendarFeed } = await import(`${root}/src/calendar-feed.ts`);
const { NotACalendar } = await import(`${root}/../domain/src/index.ts`);

const icloud: string = readFileSync(`${root}/test/icloud-calendar.ics`, "utf8");
const range = (from: string, to: string) => ({ from: new Date(from), to: new Date(to) });
const week = range("2026-12-19T23:00:00Z", "2026-12-27T23:00:00Z");
const feed = (events: string[][], head: string[] = [], eol = "\r\n") =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//probe//EN", ...head, ...events.flatMap((e) => ["BEGIN:VEVENT", ...e, "END:VEVENT"]), "END:VCALENDAR", ""].join(eol);
const short = (e: any) => `${e.startsAt.toISOString().slice(0, 16)}Z to ${e.endsAt.toISOString().slice(0, 16)}Z ${e.title}${e.allDay ? " [all day]" : ""}${e.free ? " [free]" : ""}`;
const events = (text: string, r = week) => readCalendarFeed(text, r).events.sort((a: any, b: any) => +a.startsAt - +b.startsAt || a.title.localeCompare(b.title));
const list = (text: string, r = week) => events(text, r).map(short);
const starts = (text: string, r = week) => events(text, r).map((e: any) => e.startsAt.toISOString().slice(0, 16) + "Z");

const sections: { id: number; title: string; rows: { what: string; expected: unknown; got: unknown; ok: boolean }[] }[] = [];
const section = (id: number, title: string) => sections.push({ id, title, rows: [] });
function check(what: string, expected: unknown, run: () => unknown) {
  let got: unknown;
  try { got = run(); } catch (error) { got = `threw ${(error as Error).constructor.name}: ${(error as Error).message}`; }
  sections.at(-1)!.rows.push({ what, expected, got, ok: JSON.stringify(got) === JSON.stringify(expected) });
}

section(1, "Worked example, 20 to 27 Dec 2026");
const table = [
  "2026-12-23T00:00Z to 2026-12-24T00:00Z Test hele dag [all day]",
  "2026-12-23T14:00Z to 2026-12-23T15:00Z Test dagelijks",
  "2026-12-23T14:00Z to 2026-12-23T15:00Z Test gewoon",
  "2026-12-23T14:00Z to 2026-12-23T15:00Z Test vers",
  "2026-12-24T14:00Z to 2026-12-24T15:00Z Test dagelijks aangepast",
  "2026-12-26T14:00Z to 2026-12-26T15:00Z Test dagelijks",
  "2026-12-27T14:00Z to 2026-12-27T15:00Z Test dagelijks",
];
check("Feed kept in the tests (15:00 Amsterdam = 14:00Z)", table, () => list(icloud));
check("Same events without the VTIMEZONE (zone by name)", table, () => list(icloud.replace(/BEGIN:VTIMEZONE[\s\S]*END:VTIMEZONE\r?\n/, "")));
const spec = [...icloud.matchAll(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g)].length;
check("VEVENT blocks in the recorded feed, as in the spec", 5, () => spec);
check("A VTIMEZONE for Europe/Amsterdam is in the file", true, () => /BEGIN:VTIMEZONE\r?\nTZID:Europe\/Amsterdam/.test(icloud));

const weekly = ["UID:w", "SUMMARY:Weekly", "DTSTART:20261201T090000Z", "DTEND:20261201T100000Z", "RRULE:FREQ=WEEKLY"];
section(2, "Series, removed and changed occurrences");
check("Daily series, range 23 to 25 Dec", ["2026-12-23T09:00Z", "2026-12-24T09:00Z"], () => starts(feed([["UID:d", "DTSTART:20261201T090000Z", "DURATION:PT1H", "RRULE:FREQ=DAILY"]]), range("2026-12-23T00:00:00Z", "2026-12-25T00:00:00Z")));
check("Removed occurrence (EXDATE) gives none", [], () => list(feed([[...weekly, "EXDATE:20261222T090000Z"]])));
check("Moved into the range from 3 weeks later", ["2026-12-21T12:00Z to 2026-12-21T13:00Z Moved in", "2026-12-22T09:00Z to 2026-12-22T10:00Z Weekly"],
  () => list(feed([weekly, ["UID:w", "SUMMARY:Moved in", "RECURRENCE-ID:20270112T090000Z", "DTSTART:20261221T120000Z", "DTEND:20261221T130000Z"]])));
check("Moved out of the range", [], () => list(feed([weekly, ["UID:w", "SUMMARY:Weekly", "RECURRENCE-ID:20261222T090000Z", "DTSTART:20270108T090000Z", "DTEND:20270108T100000Z"]])));
check("Moved within the range: new day only", ["2026-12-24T16:00Z to 2026-12-24T17:00Z Thursday now"],
  () => list(feed([weekly, ["UID:w", "SUMMARY:Thursday now", "RECURRENCE-ID:20261222T090000Z", "DTSTART:20261224T160000Z", "DTEND:20261224T170000Z"]])));
check("Changed entry written before its series", ["2026-12-24T16:00Z to 2026-12-24T17:00Z Thursday now"],
  () => list(feed([["UID:w", "SUMMARY:Thursday now", "RECURRENCE-ID:20261222T090000Z", "DTSTART:20261224T160000Z", "DTEND:20261224T170000Z"], weekly])));
check("All day weekly series with one day removed", ["2026-12-28T00:00Z to 2026-12-29T00:00Z Off [all day]"],
  () => list(feed([["UID:o", "SUMMARY:Off", "DTSTART;VALUE=DATE:20261214", "RRULE:FREQ=WEEKLY", "EXDATE;VALUE=DATE:20261221"]]), range("2026-12-20T00:00:00Z", "2026-12-29T00:00:00Z")));

section(3, "Ids and series ids");
check("Single event: id is the UID, series id null", [["single@x", null]], () => events(feed([["UID:single@x", "DTSTART:20261221T090000Z", "DURATION:PT1H"]])).map((e: any) => [e.id, e.seriesId]));
check("Worked example: series occurrences carry the UID as series id, 4 distinct ids", [4, 4, true], () => {
  const uid = "6c2df40c-4d34-480c-9dbf-4b3b4c400cce";
  const own = events(icloud).filter((e: any) => e.seriesId === uid);
  return [own.length, new Set(own.map((e: any) => e.id)).size, own.every((e: any) => e.id.startsWith(uid) && e.id !== uid)];
});
check("Moved occurrence keeps the id of its original start", true, () => {
  const tuesday = range("2026-12-22T00:00:00Z", "2026-12-23T00:00:00Z");
  const before = events(feed([weekly]), tuesday)[0].id;
  const after = events(feed([weekly, ["UID:w", "RECURRENCE-ID:20261222T090000Z", "DTSTART:20261224T160000Z", "DTEND:20261224T170000Z"]]))[0].id;
  return before === after;
});
sections.at(-1)!.rows.push({ what: "Ids as returned for the series", expected: "(shown)", got: events(icloud).filter((e: any) => e.seriesId).map((e: any) => e.id), ok: true });

section(4, "Time zones");
const thursdays = [["UID:t", "DTSTART;TZID=Europe/Amsterdam:20270107T150000", "DTEND;TZID=Europe/Amsterdam:20270107T160000", "RRULE:FREQ=WEEKLY"]];
const dst = range("2027-03-22T00:00:00Z", "2027-04-04T00:00:00Z");
const zone = icloud.match(/BEGIN:VTIMEZONE[\s\S]*END:VTIMEZONE/)![0].split(/\r?\n/);
check("Weekly Thursday, zone defined in the feed", ["2027-03-25T14:00Z", "2027-04-01T13:00Z"], () => starts(feed(thursdays, zone), dst));
check("Weekly Thursday, zone by name only", ["2027-03-25T14:00Z", "2027-04-01T13:00Z"], () => starts(feed(thursdays), dst));
check("Definition in the feed wins over the name (Amsterdam defined as +05:00)", ["2026-12-21T05:00Z"], () =>
  starts(feed([["UID:a", "DTSTART;TZID=Europe/Amsterdam:20261221T100000", "DURATION:PT1H"]], ["BEGIN:VTIMEZONE", "TZID:Europe/Amsterdam", "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0500", "TZOFFSETTO:+0500", "END:STANDARD", "END:VTIMEZONE"])));
const nine = (s: string) => [["UID:a", s, "DURATION:PT1H"]];
check("Zone name America/New_York, no definition", ["2026-12-21T14:00Z"], () => starts(feed(nine("DTSTART;TZID=America/New_York:20261221T090000"))));
check("Time in UTC, feed has a zone", ["2026-12-21T09:00Z"], () => starts(feed(nine("DTSTART:20261221T090000Z"), ["X-WR-TIMEZONE:Asia/Tokyo"])));
check("Time without zone, X-WR-TIMEZONE Asia/Tokyo", ["2026-12-21T00:00Z"], () => starts(feed(nine("DTSTART:20261221T090000"), ["X-WR-TIMEZONE:Asia/Tokyo"])));
check("Time without zone, no X-WR-TIMEZONE", ["2026-12-21T09:00Z"], () => starts(feed(nine("DTSTART:20261221T090000"))));

section(5, "All day events");
check("Dates only, three days", ["2026-12-22T00:00Z to 2026-12-25T00:00Z Trip [all day]"], () => list(feed([["UID:a", "SUMMARY:Trip", "DTSTART;VALUE=DATE:20261222", "DTEND;VALUE=DATE:20261225"]])));
check("Dates only, without an end", ["2026-12-25T00:00Z to 2026-12-26T00:00Z Day [all day]"], () => list(feed([["UID:a", "SUMMARY:Day", "DTSTART;VALUE=DATE:20261225"]])));
check("Timed event of 24 hours is not all day", [false], () => events(feed([["UID:a", "DTSTART:20261222T000000Z", "DTEND:20261223T000000Z"]])).map((e: any) => e.allDay));

const one = ["UID:a", "SUMMARY:A", "DTSTART:20261221T090000Z", "DTEND:20261221T100000Z"];
section(6, "Cancelled, free, never declined, no time");
check("STATUS:CANCELLED left out", [], () => list(feed([[...one, "STATUS:CANCELLED"]])));
check("TRANSP:TRANSPARENT is free", [true], () => events(feed([[...one, "TRANSP:TRANSPARENT"]])).map((e: any) => e.free));
check("TRANSP:OPAQUE is not free", [false], () => events(feed([[...one, "TRANSP:OPAQUE"]])).map((e: any) => e.free));
check("All attendees DECLINED: still not declined", [false], () => events(feed([[...one, "ORGANIZER:mailto:o@example.com", "ATTENDEE;PARTSTAT=DECLINED:mailto:ann@example.com"]])).map((e: any) => e.declined));
check("No end, no duration: left out", [], () => list(feed([["UID:a", "DTSTART:20261221T090000Z"]])));
check("End equals start: left out", [], () => list(feed([["UID:a", "DTSTART:20261221T090000Z", "DTEND:20261221T090000Z"]])));
check("DURATION:PT0S: left out", [], () => list(feed([["UID:a", "DTSTART:20261221T090000Z", "DURATION:PT0S"]])));

section(7, "Name of the calendar");
check("Worked example", "Huygen test", () => readCalendarFeed(icloud, week).name);
check("No X-WR-CALNAME: none", null, () => readCalendarFeed(feed([one]), week).name);

section(8, "Bounded series (time in ms, limit 3000)");
const rules: [string, string, number][] = [
  ["Daily since 2016, no end", "RRULE:FREQ=DAILY", 8],
  ["Daily since 2016, COUNT=5000", "RRULE:FREQ=DAILY;COUNT=5000", 8],
  ["Weekly since 2016, no end", "RRULE:FREQ=WEEKLY", 1],
  ["Every minute, no end (more than the step limit)", "RRULE:FREQ=MINUTELY", -1],
  ["Rule that matches nothing", "RRULE:FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30", 0],
];
for (const [name, rule, count] of rules) {
  const text = feed([["UID:a", "DTSTART:20161221T090000Z", "DURATION:PT15M", rule]]);
  const begin = performance.now();
  const n = events(text).length;
  const ms = Math.round(performance.now() - begin);
  sections.at(-1)!.rows.push({ what: name, expected: count < 0 ? "answers within 3000 ms" : `${count} events within 3000 ms`, got: `${n} events in ${ms} ms`, ok: ms < 3000 && (count < 0 || n === count) });
}
const many = feed(Array.from({ length: 200 }, (_, i) => [`UID:${i}`, "DTSTART;TZID=Europe/Amsterdam:20161221T100000", "DURATION:PT1H", "RRULE:FREQ=DAILY"]), zone);
let begin = performance.now();
let outcome: string;
try { outcome = `${events(many).length} events`; } catch (e) { outcome = `threw ${(e as Error).constructor.name}`; }
let ms = Math.round(performance.now() - begin);
sections.at(-1)!.rows.push({ what: "200 daily series of ten years in one feed", expected: "answers or gives up, within about 5000 ms", got: `${outcome} in ${ms} ms`, ok: ms < 6000 });

section(9, "A text that is not a calendar");
const refused = (text: string) => () => { try { readCalendarFeed(text, week); return "accepted"; } catch (e) { return e instanceof NotACalendar ? "refused (NotACalendar)" : `other error ${(e as Error).message}`; } };
for (const [name, text] of [["empty", ""], ["plain text", "hello"], ["HTML sign in page", "<!DOCTYPE html><html><body>Sign in</body></html>"], ["JSON", '{"a":1}'], ["vCard", "BEGIN:VCARD\r\nVERSION:4.0\r\nFN:A\r\nEND:VCARD\r\n"], ["lone VEVENT", "BEGIN:VEVENT\r\nUID:a\r\nEND:VEVENT\r\n"], ["calendar cut short", icloud.slice(0, 900)], ["binary", "\u0000\u0001\u0002"]])
  check(name, "refused (NotACalendar)", refused(text));
check("Control: calendar with LF line endings is read", ["2026-12-21T09:00Z"], () => starts(feed([one], [], "\n")));
check("Control: empty calendar is read, no events", [], () => list(feed([])));

section(10, "Outside the criteria: observations, not counted");
check("X-WR-CALNAME written as \"Work\\, private\"", "Work, private", () => readCalendarFeed(feed([one], ["X-WR-CALNAME:Work\\, private"]), week).name);
check("SUMMARY written with an escaped comma is unescaped", ["A, B"], () => events(feed([["UID:a", "SUMMARY:A\\, B", "DTSTART:20261221T090000Z", "DURATION:PT1H"]])).map((e: any) => e.title));
check("Calendar with a byte order mark is read", ["2026-12-21T09:00Z"], () => starts("\uFEFF" + feed([one])));

writeFileSync(process.argv[2]!, JSON.stringify(sections, null, 1));
for (const s of sections) for (const r of s.rows) console.log(s.id, r.ok ? "ok  " : "FAIL", r.what, r.ok && s.id !== 8 ? "" : JSON.stringify(r.got));
