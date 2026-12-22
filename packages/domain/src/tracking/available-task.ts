import { and, eq, projectTasks, tasks, type activityChoices, type calendarChoices, type timeEntries } from "@huygen/db";

export function isTaskOnProject(chosen: typeof activityChoices | typeof calendarChoices | typeof timeEntries) {
  return and(
    eq(projectTasks.workspaceId, chosen.workspaceId),
    eq(projectTasks.projectId, chosen.projectId),
    eq(projectTasks.taskId, chosen.taskId),
  );
}

export const isUnarchivedTask = and(eq(tasks.workspaceId, projectTasks.workspaceId), eq(tasks.id, projectTasks.taskId), eq(tasks.archived, false));
