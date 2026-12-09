import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { AddTaskForm } from "./add-task-form";
import { TaskItem } from "./task-item";

export default async function TasksPage() {
  const response = await (await serverClient()).v1.tasks.$get();
  if (!response.ok) return redirectToSignIn();
  const { tasks } = await response.json();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-8 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Tasks</h1>
      {tasks.length === 0 ? (
        <p className="text-sm text-stone-500">No tasks yet.</p>
      ) : (
        <ul className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white">
          {tasks.map((task) => (
            <TaskItem key={task.id} task={task} />
          ))}
        </ul>
      )}
      <AddTaskForm />
    </main>
  );
}
