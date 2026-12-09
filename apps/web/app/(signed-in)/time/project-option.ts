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
