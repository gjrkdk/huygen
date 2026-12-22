import { and, eq, projectTasks, tasks, type activityChoices, type calendarChoices } from "@huygen/db";

export function isTaskOnProject(choices: typeof activityChoices | typeof calendarChoices) {
  return and(
    eq(projectTasks.workspaceId, choices.workspaceId),
    eq(projectTasks.projectId, choices.projectId),
    eq(projectTasks.taskId, choices.taskId),
  );
}

export const isUnarchivedTask = and(eq(tasks.workspaceId, projectTasks.workspaceId), eq(tasks.id, projectTasks.taskId), eq(tasks.archived, false));
