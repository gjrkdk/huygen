export interface ProjectOption {
  id: string;
  label: string;
  tasks: { id: string; name: string }[];
}

interface EntryOnProject {
  project: { id: string };
  task: { id: string; name: string } | null;
}

export function tasksToChooseFrom(entry: EntryOnProject, projects: ProjectOption[], projectId: string) {
  const available = projects.find((project) => project.id === projectId)?.tasks ?? [];
  const kept = projectId === entry.project.id ? entry.task : null;
  return kept && !available.some((task) => task.id === kept.id) ? [kept, ...available] : available;
}
