export interface ProjectOption {
  id: string;
  label: string;
  tasks: { id: string; name: string }[];
}

export function projectOptionsOf(
  projects: { id: string; name: string; client: { name: string }; tasks: { id: string; name: string; archived: boolean }[] }[],
): ProjectOption[] {
  return projects.map(({ id, name, client, tasks }) => ({
    id,
    label: `${name} · ${client.name}`,
    tasks: tasks.filter((task) => !task.archived),
  }));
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
