import type { ComponentProps } from "react";

export function TaskSelect({
  tasks,
  ...props
}: { tasks: { id: string; name: string }[] } & Omit<ComponentProps<"select">, "name" | "children">) {
  return (
    <select name="taskId" {...props}>
      <option value="">No task</option>
      {tasks.map((task) => (
        <option key={task.id} value={task.id}>
          {task.name}
        </option>
      ))}
    </select>
  );
}
