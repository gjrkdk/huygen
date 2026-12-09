import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { formatDate, formatMoney } from "@huygen/api/format";
import { AddProjectForm } from "./add-project-form";
import { AddRateForm } from "./add-rate-form";
import { ProjectTasksForm } from "./project-tasks-form";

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
                <span className="tabular-nums">{formatMoney(project.hourlyRate)} per hour</span>
              </div>
              <ul aria-label={`Rate history of ${project.name}`} className="flex flex-col gap-0.5 text-stone-600">
                {rateHistoryOf(project).map((rate) => (
                  <li key={`${rate.task?.id ?? "project"} ${rate.startsOn}`} className="tabular-nums">
                    {formatMoney(rate.hourlyRate)} per hour{rate.task && ` for ${rate.task.name}`} from{" "}
                    {formatDate(rate.startsOn)}
                  </li>
                ))}
              </ul>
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
      <AddProjectForm clients={clients.map(({ id, name }) => ({ id, name }))} />
    </main>
  );
}

interface Rate {
  hourlyRate: { amount: number; currency: string };
  startsOn: string;
  task?: { id: string; name: string };
}

function rateHistoryOf(project: { rates: Rate[]; taskRates: Rate[] }) {
  return [...project.rates, ...project.taskRates].toSorted((a, b) => b.startsOn.localeCompare(a.startsOn));
}
