"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { useLocalToday } from "@/lib/local-date";
import { centsFromEuros, eurosFromCents, invalidEuros } from "@/lib/money";

const unexpectedFailure = "The hourly rate could not be added. Try again.";

const fieldNames = ["hourlyRate", "startsOn"] as const;

interface Project {
  id: string;
  name: string;
  hourlyRate: { amount: number };
  tasks: { id: string; name: string; archived: boolean }[];
}

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1 aria-invalid:border-red-700";

export function AddRateForm({ project }: { project: Project }) {
  const today = useLocalToday();
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const tasksToRate = project.tasks.filter((task) => !task.archived);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = centsFromEuros(String(data.get("hourlyRate")));
    if (amount === undefined) {
      problem.failField("hourlyRate", invalidEuros);
      return;
    }
    setSubmitting(true);
    problem.clear();
    try {
      const json = { hourlyRate: { amount, currency: "EUR" as const }, startsOn: String(data.get("startsOn")) };
      const taskId = String(data.get("taskId") ?? "");
      const projectRoutes = browserClient().v1.projects[":id"];
      const response = taskId
        ? await projectRoutes.tasks[":taskId"].rates.$post({ param: { id: project.id, taskId }, json })
        : await projectRoutes.rates.$post({ param: { id: project.id }, json });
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
    <form onSubmit={submit} className="flex flex-col gap-1">
      {problem.formError}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-stone-600">
          New hourly rate for {project.name} (EUR)
          <input
            name="hourlyRate"
            inputMode="decimal"
            defaultValue={eurosFromCents(project.hourlyRate.amount)}
            {...problem.describedBy("hourlyRate")}
            className={`w-24 ${inputClass}`}
          />
        </label>
        <label className="flex items-center gap-2 text-stone-600">
          <span>
            <span className="sr-only">New rate for {project.name} </span>
            starts on
          </span>
          <input
            key={today}
            name="startsOn"
            type="date"
            defaultValue={today}
            {...problem.describedBy("startsOn")}
            className={inputClass}
          />
        </label>
        {tasksToRate.length > 0 && (
          <label className="flex items-center gap-2 text-stone-600">
            <span>
              <span className="sr-only">New rate for {project.name} </span>
              applies to
            </span>
            <select name="taskId" defaultValue="" className={inputClass}>
              <option value="">the whole project</option>
              {tasksToRate.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60"
        >
          Add rate
        </button>
      </div>
      {problem.fieldError("hourlyRate")}
      {problem.fieldError("startsOn")}
    </form>
  );
}
