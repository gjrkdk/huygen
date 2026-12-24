import { readFileSync } from "node:fs";
import { readCalendarFeed, calendarNameIn } from "/home/worker/work/huygen/373/packages/api/src/calendar-feed";
const range = { from: new Date("2026-12-19T23:00:00Z"), to: new Date("2026-12-27T23:00:00Z") };
for (const name of ["whole", "rrule", "colon", "page"]) {
  const text = readFileSync(`${process.env.TMPDIR}/v373/feeds/${name}.ics`, "utf8");
  try {
    const { events } = readCalendarFeed(text, range);
    console.log(`${name}.ics: name "${calendarNameIn(text)}", ${events.length} events`);
    events.map((e) => `  ${e.startsAt.toISOString().slice(0, 16)} ${e.title}${e.allDay ? " (all day)" : ""}`).sort().forEach((l) => console.log(l));
  } catch (error) {
    console.log(`${name}.ics: refused, ${(error as Error).constructor.name}`);
  }
}
