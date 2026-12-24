import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { managesTheWorkspace } from "@/lib/role";
import { formatDate, formatMoney } from "@huygen/api/format";
import { DeleteUnused } from "../delete-unused";
import { AddMemberRateForm } from "./add-member-rate-form";
import { AddProjectForm } from "./add-project-form";
import { AddRateForm } from "./add-rate-form";
import { BillingModeForm } from "./billing-mode-form";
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
  const manages = await managesTheWorkspace();
  const people = manages ? await teamPeople() : [];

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
                {project.hourlyRate && <span className="tabular-nums">{formatMoney(project.hourlyRate)} per hour</span>}
              </div>
              {project.hourlyRate && project.rates && project.taskRates && project.memberRates && (
                <>
                  <RateHistory
                    project={{ ...project, rates: project.rates, taskRates: project.taskRates, memberRates: project.memberRates }}
                    today={today}
                  />
                  {manages && project.billingMode && (
                    <BillingModeForm key={project.billingMode} project={{ ...project, billingMode: project.billingMode }} />
                  )}
                  {manages && (
                    <AddRateForm
                      key={JSON.stringify([project.rates, project.taskRates, project.tasks])}
                      project={{ ...project, hourlyRate: project.hourlyRate }}
                    />
                  )}
                  {manages && project.billingMode === "person" && people.length > 0 && (
                    <AddMemberRateForm
                      key={JSON.stringify(project.memberRates)}
                      project={{ ...project, hourlyRate: project.hourlyRate }}
                      people={people}
                    />
                  )}
                </>
              )}
              <p className="text-stone-600">
                {project.tasks.length === 0
                  ? "No tasks"
                  : `Tasks: ${project.tasks.map((task) => (task.archived ? `${task.name} (archived)` : task.name)).join(", ")}`}
              </p>
              {manages && (tasksToChoose.length > 0 || project.tasks.length > 0) && (
                <ProjectTasksForm
                  key={project.tasks.map((task) => task.id).join()}
                  project={project}
                  tasks={tasksToChoose}
                />
              )}
              {manages && <DeleteUnused kind="project" id={project.id} />}
            </li>
          ))}
        </ul>
      )}
      {manages && (
        <AddProjectForm clients={clients.flatMap((client) => ("currency" in client ? [{ id: client.id, name: client.name, currency: client.currency }] : []))} />
      )}
    </main>
  );
}

async function teamPeople() {
  const response = await (await serverClient()).v1.team.$get();
  if (!response.ok) return [];
  const { members } = await response.json();
  return members.map(({ userId, displayName }) => ({ id: userId, name: displayName }));
}

function RateLine({ rate, appliesTo }: { rate: ListedRate; appliesTo?: string }) {
  return (
    <li className="tabular-nums">
      {formatMoney(rate.hourlyRate)} per hour{appliesTo && ` for ${appliesTo}`} from {formatDate(rate.startsOn)}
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
        rates.map((rate) => <RateLine key={`${task.id} ${rate.startsOn}`} rate={rate} appliesTo={task.name} />),
      )}
      {history.byPerson.flatMap(({ person, rates }) =>
        rates.map((rate) => <RateLine key={`${person.id} ${rate.startsOn}`} rate={rate} appliesTo={person.name} />),
      )}
    </ul>
  );
}
