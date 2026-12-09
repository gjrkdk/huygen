import Link from "next/link";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { formatMinutes } from "@huygen/api/format";
import { AddTimeEntryForm } from "./add-time-entry-form";
import { TimeEntryItem } from "./time-entry-item";
import { Timer } from "./timer";

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function dayName(date: string) {
  return dayFormat.format(new Date(`${date}T00:00:00Z`)).replace(",", "");
}

export default async function TimePage() {
  const api = await serverClient();
  const [entriesResponse, projectsResponse, timerResponse] = await Promise.all([
    api.v1["time-entries"].$get(),
    api.v1.projects.$get(),
    api.v1.timer.$get(),
  ]);
  if (!entriesResponse.ok || !projectsResponse.ok || !timerResponse.ok) return redirectToSignIn();
  const { days } = await entriesResponse.json();
  const { timer } = await timerResponse.json();
  const { projects } = await projectsResponse.json();
  const today = new Date().toISOString().slice(0, 10);
  const projectOptions = projects.map(({ id, name, client, tasks }) => ({
    id,
    label: `${name} · ${client.name}`,
    tasks: tasks.filter((task) => !task.archived),
  }));

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-8 px-6 py-12">
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Time</h1>
        <Link href="/time/week" className="text-sm font-medium text-stone-600 hover:text-stone-900">
          Week view
        </Link>
      </div>
      <Timer running={timer} projects={projectOptions} />
      <AddTimeEntryForm today={today} projects={projectOptions} />
      {days.length === 0 ? (
        <p className="text-sm text-stone-500">No time entries yet.</p>
      ) : (
        days.map((day) => (
          <section key={day.date} aria-labelledby={`day-${day.date}`} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-4">
              <h2 id={`day-${day.date}`} className="text-lg font-semibold tracking-tight">
                {dayName(day.date)}
              </h2>
              <span className="text-sm tabular-nums text-stone-600">Total {formatMinutes(day.totalMinutes)}</span>
            </div>
            <ul className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white">
              {day.entries.map((entry) => (
                <TimeEntryItem key={entry.id} entry={entry} projects={projectOptions} />
              ))}
            </ul>
          </section>
        ))
      )}
    </main>
  );
}
