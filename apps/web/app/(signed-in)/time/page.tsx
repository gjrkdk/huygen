import Link from "next/link";
import { dayName } from "@/lib/day-name";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { chosenPerson, timeViewer } from "@/lib/time-viewer";
import { projectOptionsOf } from "./project-option";
import { formatMinutes } from "@huygen/api/format";
import { AddTimeEntryForm } from "./add-time-entry-form";
import { PersonFilter } from "./person-filter";
import { TimeEntryItem } from "./time-entry-item";
import { Timer } from "./timer";

export default async function TimePage({ searchParams }: { searchParams: Promise<{ person?: string }> }) {
  const viewer = await timeViewer();
  if (!viewer) return redirectToSignIn();
  const person = chosenPerson(viewer, (await searchParams).person);
  const api = await serverClient();
  const [entriesResponse, projectsResponse, timerResponse] = await Promise.all([
    api.v1["time-entries"].$get({ query: person ? { personId: person } : {} }),
    api.v1.projects.$get(),
    api.v1.timer.$get(),
  ]);
  if (!entriesResponse.ok || !projectsResponse.ok || !timerResponse.ok) return redirectToSignIn();
  const { days } = await entriesResponse.json();
  const { timer } = await timerResponse.json();
  const { projects } = await projectsResponse.json();
  const today = new Date().toISOString().slice(0, 10);
  const projectOptions = projectOptionsOf(projects);

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-8 px-6 py-12">
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Time</h1>
        <Link href={person ? `/time/week?person=${encodeURIComponent(person)}` : "/time/week"} className="text-sm font-medium text-stone-600 hover:text-stone-900">
          Week view
        </Link>
      </div>
      <Timer running={timer} projects={projectOptions} />
      <AddTimeEntryForm
        today={today}
        projects={projectOptions}
        people={viewer.people}
        personId={person ?? viewer.userId}
      />
      {viewer.people && <PersonFilter people={viewer.people} chosen={person} />}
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
                <TimeEntryItem
                  key={entry.id}
                  entry={entry}
                  projects={projectOptions}
                  showsPerson={viewer.people !== null || entry.person.id !== viewer.userId}
                  ownEntry={entry.person.id === viewer.userId}
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </main>
  );
}
