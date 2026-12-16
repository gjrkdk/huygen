import type { Person } from "@/lib/time-viewer";

export function PersonFilter({ people, chosen, date }: { people: Person[]; chosen: string | undefined; date?: string }) {
  return (
    <form method="get" aria-label="Filter by person" className="flex items-end gap-2 text-sm">
      {date && <input type="hidden" name="date" value={date} />}
      <label className="flex flex-col gap-1 font-medium">
        Person
        <select name="person" defaultValue={chosen ?? ""} className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal">
          <option value="">Everyone</option>
          {people.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="rounded-md border border-stone-300 px-3 py-2 font-medium hover:bg-stone-100">
        Show
      </button>
    </form>
  );
}
