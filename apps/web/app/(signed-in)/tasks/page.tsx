import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { managesTheWorkspace } from "@/lib/role";
import { AddTaskForm } from "./add-task-form";
import { TaskItem } from "./task-item";

export default async function TasksPage() {
  const response = await (await serverClient()).v1.tasks.$get();
  if (!response.ok) return redirectToSignIn();
  const { tasks } = await response.json();
  const active = tasks.filter((task) => !task.archived);
  const archived = tasks.filter((task) => task.archived);
  const manages = await managesTheWorkspace();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-8 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Tasks</h1>
      {active.length === 0 ? (
        <p className="text-sm text-stone-500">{archived.length === 0 ? "No tasks yet." : "Every task is archived."}</p>
      ) : (
        <ul aria-label="Tasks" className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white">
          {active.map((task) => (
            <TaskItem key={task.id} task={task} manages={manages} />
          ))}
        </ul>
      )}
      {archived.length > 0 && (
        <section aria-labelledby="archived-tasks" className="flex flex-col gap-2">
          <h2 id="archived-tasks" className="text-lg font-semibold tracking-tight">
            Archived
          </h2>
          <p className="text-sm text-stone-500">
            Archived tasks can no longer be chosen for time entries. Entries that have one keep it.
          </p>
          <ul
            aria-label="Archived tasks"
            className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white text-stone-600"
          >
            {archived.map((task) => (
              <TaskItem key={task.id} task={task} manages={manages} />
            ))}
          </ul>
        </section>
      )}
      {manages && <AddTaskForm />}
    </main>
  );
}
