import type { ComponentProps } from "react";

export function TaskSelect({
  tasks,
  none = "No task",
  ...props
}: { tasks: { id: string; name: string }[]; none?: string } & Omit<ComponentProps<"select">, "name" | "children">) {
  return (
    <select name="taskId" {...props}>
      <option value="">{none}</option>
      {tasks.map((task) => (
        <option key={task.id} value={task.id}>
          {task.name}
        </option>
      ))}
    </select>
  );
}
