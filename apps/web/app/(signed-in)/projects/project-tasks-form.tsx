"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const unexpectedFailure = "The tasks could not be saved. Try again.";

const fieldNames = ["taskIds"] as const;

interface Task {
  id: string;
  name: string;
  archived: boolean;
}

export function ProjectTasksForm({
  project,
  tasks,
}: {
  project: { id: string; name: string; tasks: Task[] };
  tasks: Pick<Task, "id" | "name">[];
}) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const available = new Set(project.tasks.map((task) => task.id));
  const archivedOnProject = project.tasks.filter((task) => task.archived);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const taskIds = new FormData(event.currentTarget).getAll("taskIds").map(String);
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.projects[":id"].tasks.$put({
        param: { id: project.id },
        json: { taskIds },
      });
      if (response.ok) {
        router.refresh();
      } else {
        await problem.report(response, unexpectedFailure);
      }
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <fieldset className="flex flex-col gap-1" {...problem.describedBy("taskIds")}>
        <legend className="text-stone-600">Tasks on {project.name}</legend>
        {problem.formError}
        <div className="flex flex-wrap items-center gap-3">
          {tasks.map((task) => (
            <label key={task.id} className="flex items-center gap-1">
              <input type="checkbox" name="taskIds" value={task.id} defaultChecked={available.has(task.id)} />
              {task.name}
            </label>
          ))}
          {archivedOnProject.map((task) => (
            <label key={task.id} className="flex items-center gap-1 text-stone-500">
              <input type="checkbox" name="taskIds" value={task.id} defaultChecked />
              {task.name} (archived)
            </label>
          ))}
          <button
            type="submit"
            disabled={submitting}
            className="rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60"
          >
            Save tasks
          </button>
        </div>
        {problem.fieldError("taskIds")}
      </fieldset>
    </form>
  );
}
