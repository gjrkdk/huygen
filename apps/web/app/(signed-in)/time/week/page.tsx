import Link from "next/link";
import { notFound } from "next/navigation";
import { redirectToSignIn } from "@/lib/sign-in";
import { agentSessionTexts } from "@/lib/agent-sessions";
import { serverClient } from "@/lib/api";
import { chosenPerson, timeViewer } from "@/lib/time-viewer";
import { PersonFilter } from "../person-filter";
import { projectOptionsOf } from "../project-option";
import { formatPeriod } from "@huygen/api/format";
import { AgentTimeOfWeek } from "./agent-time-of-week";
import { LocalWeekRedirect } from "./local-week-redirect";
import { WeekGrid } from "./week-grid";

const linkClass = "rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100";

export default async function WeekPage({ searchParams }: { searchParams: Promise<{ date?: string; person?: string }> }) {
  const { date, person: requested } = await searchParams;
  if (!date) return <LocalWeekRedirect person={requested} />;
  const viewer = await timeViewer();
  if (!viewer) return redirectToSignIn();
  const person = chosenPerson(viewer, requested);
  const personQuery = person ? `&person=${encodeURIComponent(person)}` : "";
  const api = await serverClient();
  const [weekResponse, projectsResponse] = await Promise.all([
    api.v1["time-entries"].week.$get({ query: person ? { date, personId: person } : { date } }),
    api.v1.projects.$get(),
  ]);
  if (!projectsResponse.ok) return redirectToSignIn();
  if (!weekResponse.ok) notFound();
  const week = await weekResponse.json();
  const { projects } = await projectsResponse.json();
  const projectOptions = projectOptionsOf(projects);
  const period = { from: week.days[0]!.date, to: week.days[6]!.date };

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-12">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-stone-500">Week</p>
          <h1 className="text-2xl font-semibold tracking-tight">{formatPeriod(period)}</h1>
        </div>
        <nav className="flex gap-2 text-sm">
          <Link href={`/time/week?date=${week.previousWeek}${personQuery}`} className={linkClass}>
            Previous week
          </Link>
          <Link href={`/time/week?date=${week.nextWeek}${personQuery}`} className={linkClass}>
            Next week
          </Link>
        </nav>
      </div>
      {viewer.people && <PersonFilter people={viewer.people} chosen={person} date={date} />}
      <WeekGrid
        key={`${period.from}/${person ?? ""}`}
        week={week}
        projects={projectOptions}
        people={viewer.people}
        personId={person ?? viewer.userId}
      />
      <AgentTimeOfWeek
        key={`agent-time/${period.from}/${person ?? ""}`}
        from={period.from}
        to={period.to}
        personId={person}
        showsPeople={viewer.people !== null}
        texts={await agentSessionTexts()}
      />
    </main>
  );
}
