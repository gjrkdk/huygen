import Link from "next/link";
import { activityTexts } from "@/lib/activity";
import { calendarLinkTexts, calendarTexts } from "@/lib/calendar";
import { agentSessionTexts } from "@/lib/agent-sessions";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { chosenPerson, timeViewer } from "@/lib/time-viewer";
import { projectOptionsOf } from "./project-option";
import { AddTimeEntryForm } from "./add-time-entry-form";
import { PersonFilter } from "./person-filter";
import { TimeDays, type CalendarState } from "./time-days";
import { Timer } from "./timer";

export default async function TimePage({ searchParams }: { searchParams: Promise<{ person?: string }> }) {
  const viewer = await timeViewer();
  if (!viewer) return redirectToSignIn();
  const person = chosenPerson(viewer, (await searchParams).person);
  const api = await serverClient();
  const [entriesResponse, projectsResponse, timerResponse, calendarsResponse, calendarLinksResponse] = await Promise.all([
    api.v1["time-entries"].$get({ query: person ? { personId: person } : {} }),
    api.v1.projects.$get(),
    api.v1.timer.$get(),
    api.v1.profile.calendars.$get(),
    api.v1.profile["calendar-links"].$get(),
  ]);
  if (!entriesResponse.ok || !projectsResponse.ok || !timerResponse.ok || !calendarsResponse.ok || !calendarLinksResponse.ok) return redirectToSignIn();
  const calendars = (await calendarsResponse.json()).calendars;
  const { links } = await calendarLinksResponse.json();
  const ownView = !person || person === viewer.userId;
  const calendar: CalendarState = {
    reads: ownView && (links.length > 0 || calendars.some(({ status }) => status === "connected")),
    links: ownView ? links : [],
    disconnected: ownView ? calendars.filter(({ status }) => status === "disconnected").map(({ provider }) => provider) : [],
  };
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
      <TimeDays
        days={days}
        projects={projectOptions}
        viewer={{ userId: viewer.userId, seesPeople: viewer.people !== null }}
        calendar={calendar}
        ownView={ownView}
        texts={await calendarTexts()}
        linkTexts={await calendarLinkTexts()}
        activityTexts={await activityTexts()}
        agentTexts={await agentSessionTexts()}
      />
    </main>
  );
}
