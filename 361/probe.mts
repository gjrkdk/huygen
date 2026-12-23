import { readFileSync, writeFileSync } from "node:fs";
import { readCalendarFeed } from "/home/worker/work/huygen/361/packages/api/src/calendar-feed";

const crlf = (lines: string[]) => lines.join("\r\n") + "\r\n";
const cal = (body: string[], head: string[] = []) => crlf(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Verifier//EN", ...head, ...body, "END:VCALENDAR"]);
const ev = (...l: string[]) => ["BEGIN:VEVENT", ...l, "END:VEVENT"];
const r = (from: string, to: string) => ({ from: new Date(from), to: new Date(to) });
const week = r("2026-12-19T23:00:00Z", "2026-12-27T23:00:00Z");
const stamp = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");
const rows = (text: string, range = week) => readCalendarFeed(text, range).events
  .sort((a, b) => +a.startsAt - +b.startsAt || a.title.localeCompare(b.title))
  .map((e) => `${stamp(e.startsAt)} > ${stamp(e.endsAt)} ${e.title}${e.allDay ? " [all day]" : ""}`);

const zone = ["BEGIN:VTIMEZONE", "TZID:Europe/Amsterdam",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE"];
const spec = readFileSync(new URL("./recording.ics", import.meta.url), "utf8");

interface Check { what: string; got: unknown; want: unknown }
const criteria: { title: string; checks: Check[] }[] = [];
const criterion = (title: string) => { criteria.push({ title, checks: [] }); };
const check = (what: string, got: () => unknown, want: unknown) => {
  let value: unknown;
  try { value = got(); } catch (e) { value = `throws ${(e as Error).constructor.name}`; }
  criteria.at(-1)!.checks.push({ what, got: value, want });
};
const at = (day: string, title: string) => `2026-12-${day} 14:00 > 2026-12-${day} 15:00 ${title}`;

criterion("Worked example: six events of the table and the all day event");
check("the whole iCloud recording from issue #361, 20 to 27 Dec (times in UTC; 14:00 UTC = 15:00 Amsterdam)", () => rows(spec), [
  "2026-12-23 00:00 > 2026-12-24 00:00 Test hele dag [all day]",
  at("23", "Test dagelijks"), at("23", "Test gewoon"), at("23", "Test vers"),
  at("24", "Test dagelijks aangepast"), at("26", "Test dagelijks"), at("27", "Test dagelijks")]);
check("the feed file in the tests, same range, gives the same", () => rows(readFileSync("/home/worker/work/huygen/361/packages/api/test/icloud-calendar.ics", "utf8")), rows(spec));

criterion("A series: one event per occurrence in range; removed gives none; changed gives the changed event, also moved in or out");
const daily = ev("UID:s", "SUMMARY:S", "DTSTART:20261201T100000Z", "DTEND:20261201T110000Z", "RRULE:FREQ=DAILY", "EXDATE:20261222T100000Z");
const d = (day: string, h: string, t: string) => `2026-12-${day} ${h}:00 > 2026-12-${day} ${String(+h + 1).padStart(2, "0")}:00 ${t}`;
const threeDays = r("2026-12-21T00:00:00Z", "2026-12-24T00:00:00Z");
check("daily series with 22 Dec removed, range 21 to 23 Dec", () => rows(cal(daily), threeDays), [d("21", "10", "S"), d("23", "10", "S")]);
check("occurrence of 10 Dec moved INTO the range", () => rows(cal([...daily, ...ev("UID:s", "SUMMARY:Moved in", "RECURRENCE-ID:20261210T100000Z", "DTSTART:20261222T130000Z", "DTEND:20261222T140000Z")]), threeDays),
  [d("21", "10", "S"), d("22", "13", "Moved in"), d("23", "10", "S")]);
check("occurrence of 23 Dec moved OUT of the range", () => rows(cal([...daily, ...ev("UID:s", "SUMMARY:Moved out", "RECURRENCE-ID:20261223T100000Z", "DTSTART:20270110T100000Z", "DTEND:20270110T110000Z")]), threeDays), [d("21", "10", "S")]);

criterion("Ids: single = UID without series id; occurrence = UID + original start, series id = UID");
const ids = (text: string) => readCalendarFeed(text, threeDays).events.map((e) => [e.id, e.seriesId]).sort();
check("single event", () => ids(cal(ev("UID:one", "DTSTART:20261221T100000Z", "DURATION:PT1H"))), [["one", null]]);
check("two occurrences of one series", () => ids(cal(daily)), [["s_2026-12-21T10:00:00.000Z", "s"], ["s_2026-12-23T10:00:00.000Z", "s"]]);
check("moved occurrence keeps the id of its original start", () => ids(cal([...daily, ...ev("UID:s", "RECURRENCE-ID:20261221T100000Z", "DTSTART:20261222T130000Z", "DTEND:20261222T140000Z")])),
  [["s_2026-12-21T10:00:00.000Z", "s"], ["s_2026-12-23T10:00:00.000Z", "s"]]);

criterion("Time zones");
const one = (start: string) => ev("UID:z", "SUMMARY:Z", start, "DURATION:PT1H");
const starts = (text: string, range = week) => readCalendarFeed(text, range).events.map((e) => e.startsAt.toISOString()).sort();
const fixed = ["BEGIN:VTIMEZONE", "TZID:Europe/Amsterdam", "BEGIN:STANDARD", "TZOFFSETFROM:+0500", "TZOFFSETTO:+0500", "DTSTART:19700101T000000", "END:STANDARD", "END:VTIMEZONE"];
check("definition in the feed wins over the name (defined as +05:00)", () => starts(cal([...fixed, ...one("DTSTART;TZID=Europe/Amsterdam:20261221T100000")])), ["2026-12-21T05:00:00.000Z"]);
check("no definition: the zone's name (Asia/Tokyo)", () => starts(cal(one("DTSTART;TZID=Asia/Tokyo:20261221T180000"))), ["2026-12-21T09:00:00.000Z"]);
check("UTC time is taken as it is, despite X-WR-TIMEZONE", () => starts(cal(one("DTSTART:20261221T100000Z"), ["X-WR-TIMEZONE:Asia/Tokyo"])), ["2026-12-21T10:00:00.000Z"]);
check("no zone, with X-WR-TIMEZONE:Asia/Tokyo", () => starts(cal(one("DTSTART:20261221T180000"), ["X-WR-TIMEZONE:Asia/Tokyo"])), ["2026-12-21T09:00:00.000Z"]);
check("no zone, without X-WR-TIMEZONE: UTC", () => starts(cal(one("DTSTART:20261221T180000"))), ["2026-12-21T18:00:00.000Z"]);
const thu = ev("UID:t", "DTSTART;TZID=Europe/Amsterdam:20270107T150000", "DTEND;TZID=Europe/Amsterdam:20270107T160000", "RRULE:FREQ=WEEKLY;BYDAY=TH");
const dst = r("2027-03-22T00:00:00Z", "2027-04-04T00:00:00Z");
check("weekly Thursday 15:00 Amsterdam, with definition", () => starts(cal([...zone, ...thu]), dst), ["2027-03-25T14:00:00.000Z", "2027-04-01T13:00:00.000Z"]);
check("the same, by name only", () => starts(cal(thu), dst), ["2027-03-25T14:00:00.000Z", "2027-04-01T13:00:00.000Z"]);

criterion("Dates only is an all day event");
check("one day with end, two days with end, one without end", () => rows(cal([
  ...ev("UID:a", "SUMMARY:A", "DTSTART;VALUE=DATE:20261221", "DTEND;VALUE=DATE:20261222"),
  ...ev("UID:b", "SUMMARY:B", "DTSTART;VALUE=DATE:20261222", "DTEND;VALUE=DATE:20261224"),
  ...ev("UID:c", "SUMMARY:C", "DTSTART;VALUE=DATE:20261224")])), [
  "2026-12-21 00:00 > 2026-12-22 00:00 A [all day]", "2026-12-22 00:00 > 2026-12-24 00:00 B [all day]", "2026-12-24 00:00 > 2026-12-25 00:00 C [all day]"]);

criterion("Cancelled left out; transparent is free; none declined; no-time event left out");
const flags = (...extra: string[]) => readCalendarFeed(cal(ev("UID:f", "DTSTART:20261221T100000Z", "DTEND:20261221T110000Z", ...extra)), week).events.map((e) => ({ free: e.free, declined: e.declined }));
check("STATUS:CANCELLED", () => flags("STATUS:CANCELLED"), []);
check("TRANSP:TRANSPARENT", () => flags("TRANSP:TRANSPARENT"), [{ free: true, declined: false }]);
check("TRANSP:OPAQUE", () => flags("TRANSP:OPAQUE"), [{ free: false, declined: false }]);
check("attendee who declined", () => flags("ATTENDEE;PARTSTAT=DECLINED:mailto:a@example.com"), [{ free: false, declined: false }]);
check("end equals start, no end, PT0S", () => rows(cal([
  ...ev("UID:1", "DTSTART:20261221T100000Z", "DTEND:20261221T100000Z"), ...ev("UID:2", "DTSTART:20261221T100000Z"), ...ev("UID:3", "DTSTART:20261221T100000Z", "DURATION:PT0S")])), []);

criterion("Name of the calendar from X-WR-CALNAME, none without");
check("with name", () => readCalendarFeed(spec, week).name, "Huygen test");
check("without name", () => readCalendarFeed(cal([]), week).name, null);
check("name with escaped comma", () => readCalendarFeed(cal([], ["X-WR-CALNAME:Work\\, private"]), week).name, "Work, private");

criterion("Working out a series is bounded and prompt");
const timings: string[] = [];
for (const [label, rule, count] of [["daily since 2016, no end", "FREQ=DAILY", 8], ["every second since 2016, no end", "FREQ=SECONDLY", null], ["rule that never matches", "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30", 0]] as const) {
  const t = performance.now();
  let out: unknown;
  try { out = readCalendarFeed(cal(ev("UID:p", "DTSTART:20161221T100000Z", "DURATION:PT1S", `RRULE:${rule}`)), week).events.length; } catch (e) { out = `throws ${(e as Error).constructor.name}`; }
  const ms = Math.round(performance.now() - t);
  timings.push(`${label}: ${ms} ms, ${out}`);
  check(`${label}: answers within 6 s (${ms} ms, result ${out})`, () => ms < 6000, true);
  if (count !== null) check(`${label}: number of events`, () => out, count);
}

criterion("A text that is not a calendar is refused");
for (const [label, text] of [["empty", ""], ["HTML page", "<html></html>"], ["JSON", "{}"], ["plain text", "hello"], ["vCard", crlf(["BEGIN:VCARD", "VERSION:4.0", "END:VCARD"])], ["truncated calendar", spec.slice(0, 700)]]) {
  check(label!, () => rows(text!), "throws NotACalendar");
}

criterion("Extra: points from the last review");
const ordinary = ev("UID:o", "SUMMARY:Ordinary", "DTSTART:20261221T090000Z", "DTEND:20261221T100000Z");
for (const [start, rule] of [["20240801", "FREQ=MONTHLY;INTERVAL=3;BYMONTH=1,4;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1"], ["20260201", "FREQ=MONTHLY;INTERVAL=48;BYDAY=5MO"], ["20240101", "FREQ=DAILY;INTERVAL=999999999"]]) {
  const t = performance.now();
  check(`ordinary event stays next to ${rule}`, () => rows(cal([...ev("UID:x", "SUMMARY:X", `DTSTART:${start}T090000Z`, "DURATION:PT1H", `RRULE:${rule}`), ...ordinary])), ["2026-12-21 09:00 > 2026-12-21 10:00 Ordinary"]);
  timings.push(`${rule}: ${Math.round(performance.now() - t)} ms`);
}
check("RDATE period with no time or ending before its start is left out", () => rows(cal(ev("UID:p", "SUMMARY:P", "DTSTART:20261221T090000Z", "DTEND:20261221T100000Z", "RDATE;VALUE=PERIOD:20261222T090000Z/PT0S,20261223T090000Z/20261223T080000Z,20261224T090000Z/PT1H"))),
  ["2026-12-21 09:00 > 2026-12-21 10:00 P", "2026-12-24 09:00 > 2026-12-24 10:00 P"]);

for (const freq of ["SECONDLY", "MINUTELY", "HOURLY", "DAILY", "WEEKLY", "MONTHLY", "YEARLY"]) {
  const t = performance.now();
  check(`${freq};INTERVAL=9999999999999999: start and ordinary event, nothing else`, () => rows(cal([...ev("UID:x", "SUMMARY:X", "DTSTART:20261222T090000Z", "DURATION:PT1H", `RRULE:FREQ=${freq};INTERVAL=9999999999999999`), ...ordinary])),
    ["2026-12-21 09:00 > 2026-12-21 10:00 Ordinary", "2026-12-22 09:00 > 2026-12-22 10:00 X"]);
  timings.push(`${freq} huge interval: ${Math.round(performance.now() - t)} ms`);
}
for (const [label, line] of [["DURATION of ages", "DURATION:P9999999999999W"], ["RDATE period of ages", "RDATE;VALUE=PERIOD:20261222T100000Z/P9999999999999W"]]) {
  const t = performance.now();
  check(`${label}: only that event is left out`, () => rows(cal([...ev("UID:x", "SUMMARY:X", "DTSTART:20261222T090000Z", line!), ...ordinary])), ["2026-12-21 09:00 > 2026-12-21 10:00 Ordinary"]);
  timings.push(`${label}: ${Math.round(performance.now() - t)} ms`);
}

let failed = 0;
for (const c of criteria) {
  console.log(`\n## ${c.title}`);
  for (const k of c.checks) {
    const ok = JSON.stringify(k.got) === JSON.stringify(k.want);
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"} ${k.what}`);
    if (!ok) console.log("  got ", JSON.stringify(k.got), "\n  want", JSON.stringify(k.want));
  }
}
console.log(`\n${failed} failed`, timings);
writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify(criteria));
