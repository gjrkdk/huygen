import type { ComponentProps } from "react";
import type { Person } from "@/lib/time-viewer";

export function PersonSelect({ people, ...props }: { people: Person[] } & ComponentProps<"select">) {
  return (
    <select name="personId" {...props}>
      {people.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}
