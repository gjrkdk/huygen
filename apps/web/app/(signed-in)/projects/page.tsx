import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { formatDate, formatMoney } from "@huygen/api/format";
import { AddProjectForm } from "./add-project-form";
import { AddRateForm } from "./add-rate-form";
import { ProjectTasksForm } from "./project-tasks-form";
import { rateHistoryOf, type ListedRate } from "./rate-history";

export default async function ProjectsPage() {
  const api = await serverClient();
  const [projectsResponse, clientsResponse, tasksResponse] = await Promise.all([
    api.v1.projects.$get(),
    api.v1.clients.$get(),
    api.v1.tasks.$get(),
  ]);
  if (!projectsResponse.ok || !clientsResponse.ok || !tasksResponse.ok) return redirectToSignIn();
  const { projects } = await projectsResponse.json();
  const { clients } = await clientsResponse.json();
  const { tasks } = await tasksResponse.json();
  const today = new Date().toISOString().slice(0, 10);
  const tasksToChoose = tasks.filter((task) => !task.archived);

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-8 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
      {projects.length === 0 ? (
        <p className="text-sm text-stone-500">No projects yet.</p>
      ) : (
        <ul className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white">
          {projects.map((project) => (
            <li key={project.id} className="flex flex-col gap-2 px-4 py-3 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <span>
                  <span className="font-medium">{project.name}</span>
                  <span className="text-stone-500"> · {project.client.name}</span>
                </span>
                <span className="tabular-nums">{formatMoney(project.hourlyRate, "en")} per hour</span>
              </div>
              <RateHistory project={project} today={today} />
              <AddRateForm key={JSON.stringify([project.rates, project.taskRates, project.tasks])} project={project} />
              <p className="text-stone-600">
                {project.tasks.length === 0
                  ? "No tasks"
                  : `Tasks: ${project.tasks.map((task) => (task.archived ? `${task.name} (archived)` : task.name)).join(", ")}`}
              </p>
              {(tasksToChoose.length > 0 || project.tasks.length > 0) && (
                <ProjectTasksForm
                  key={project.tasks.map((task) => task.id).join()}
                  project={project}
                  tasks={tasksToChoose}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <AddProjectForm clients={clients.map(({ id, name, currency }) => ({ id, name, currency }))} />
    </main>
  );
}

function RateLine({ rate, forTask }: { rate: ListedRate; forTask?: string }) {
  return (
    <li className="tabular-nums">
      {formatMoney(rate.hourlyRate, "en")} per hour{forTask && ` for ${forTask}`} from {formatDate(rate.startsOn)}
      {rate.applies && <span className="font-medium text-stone-900"> (applies today)</span>}
    </li>
  );
}

function RateHistory({
  project,
  today,
}: {
  project: Parameters<typeof rateHistoryOf>[0] & { name: string };
  today: string;
}) {
  const history = rateHistoryOf(project, today);
  return (
    <ul aria-label={`Rate history of ${project.name}`} className="flex flex-col gap-0.5 text-stone-600">
      {history.project.map((rate) => (
        <RateLine key={rate.startsOn} rate={rate} />
      ))}
      {history.byTask.flatMap(({ task, rates }) =>
        rates.map((rate) => <RateLine key={`${task.id} ${rate.startsOn}`} rate={rate} forTask={task.name} />),
      )}
    </ul>
  );
}
