import { useState } from "react";
import type { CalendarTexts } from "@/lib/calendar-texts";
import type { useFormProblem } from "@/lib/form-problem";
import type { ProjectOption } from "./project-option";
import { TaskSelect } from "./task-select";

export const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1 text-stone-900 aria-invalid:border-red-700";

function knownProject(projects: ProjectOption[], projectId: string | null) {
  return projects.some((project) => project.id === projectId) ? projectId! : "";
}

export function destinationIn(data: FormData) {
  return { projectId: String(data.get("projectId")), taskId: String(data.get("taskId") ?? "") || null };
}

export function DestinationFields({
  projects,
  remembered,
  problem,
  texts,
}: {
  projects: ProjectOption[];
  remembered: { projectId: string | null; taskId: string | null };
  problem: Pick<ReturnType<typeof useFormProblem<"projectId" | "taskId">>, "describedBy" | "fieldError">;
  texts: Pick<CalendarTexts, "project" | "chooseProject" | "task" | "noTask">;
}) {
  const [projectId, setProjectId] = useState(knownProject(projects, remembered.projectId));
  const tasks = projects.find((project) => project.id === projectId)?.tasks ?? [];
  const rememberedTask = projectId === remembered.projectId && tasks.some((task) => task.id === remembered.taskId) ? remembered.taskId! : "";

  return (
    <>
      <div className="flex flex-1 flex-col gap-1">
        <label className="flex flex-col gap-1">
          {texts.project}
          <select
            name="projectId"
            required
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
            {...problem.describedBy("projectId")}
            className={inputClass}
          >
            <option value="" disabled>
              {texts.chooseProject}
            </option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.label}
              </option>
            ))}
          </select>
        </label>
        {problem.fieldError("projectId")}
      </div>
      {tasks.length > 0 && (
        <div className="flex flex-1 flex-col gap-1">
          <label className="flex flex-col gap-1">
            {texts.task}
            <TaskSelect key={projectId} tasks={tasks} none={texts.noTask} defaultValue={rememberedTask} {...problem.describedBy("taskId")} className={inputClass} />
          </label>
          {problem.fieldError("taskId")}
        </div>
      )}
    </>
  );
}
