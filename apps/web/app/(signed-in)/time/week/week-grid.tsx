"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ComponentProps, type FormEvent, type KeyboardEvent } from "react";
import { dayName } from "@/lib/day-name";
import { browserClient } from "@/lib/browser-api";
import { formatMinutes } from "@huygen/api/format";
import { useFormProblem } from "@/lib/form-problem";
import type { ProjectOption } from "../project-option";
import type { Person } from "@/lib/time-viewer";
import { PersonSelect } from "../person-select";
import { TaskSelect } from "../task-select";

interface Cell {
  date: string;
  totalMinutes: number;
  editable: boolean;
  entry: { id: string; note: string | null } | null;
}

interface Week {
  days: { date: string; totalMinutes: number }[];
  totalMinutes: number;
  rows: {
    person: Person;
    project: { id: string; name: string; client: { name: string } };
    task: { id: string; name: string } | null;
    cells: Cell[];
    totalMinutes: number;
  }[];
}

interface SavedCell {
  entry: Cell["entry"];
  duration: string;
}

interface NewRow {
  personId: string;
  projectId: string;
  taskId: string | null;
}

interface Row {
  key: string;
  personId: string;
  projectId: string;
  taskId: string | null;
  label: string;
  cells: Cell[];
  totalMinutes: number;
}

const columnFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" });
function rowKey({ personId, projectId, taskId }: NewRow) {
  return `${projectId}/${taskId ?? ""}/${personId}`;
}

function cellKey(row: Row, cell: Cell) {
  return `${row.key}/${cell.date}`;
}

function displayedMinutes(minutes: number) {
  return minutes === 0 ? "" : formatMinutes(minutes);
}

function labelOf(person: string | undefined, project: string | undefined, task: string | undefined) {
  const label = [project, task].filter(Boolean).join(", ");
  return person ? `${person}: ${label}` : label;
}

function rowsOf(week: Week, added: NewRow[], projects: ProjectOption[], people: Person[] | null, personId: string): Row[] {
  const isInTeam = (id: string) => (people ? people.some((person) => person.id === id) : id === personId);
  const rows: Row[] = week.rows.map(({ person, project, task, cells, totalMinutes }) => ({
    key: rowKey({ personId: person.id, projectId: project.id, taskId: task?.id ?? null }),
    personId: person.id,
    projectId: project.id,
    taskId: task?.id ?? null,
    label: labelOf(people || !isInTeam(person.id) ? person.name : undefined, `${project.name} · ${project.client.name}`, task?.name),
    cells: isInTeam(person.id) ? cells : cells.map((cell) => ({ ...cell, editable: cell.editable && cell.entry !== null })),
    totalMinutes,
  }));
  for (const newRow of added) {
    const key = rowKey(newRow);
    if (rows.some((row) => row.key === key)) continue;
    const project = projects.find(({ id }) => id === newRow.projectId);
    const task = project?.tasks.find(({ id }) => id === newRow.taskId);
    const person = people?.find(({ id }) => id === newRow.personId);
    rows.push({
      key,
      ...newRow,
      label: labelOf(person?.name, project?.label, task?.name),
      cells: week.days.map(({ date }) => ({ date, totalMinutes: 0, editable: true, entry: null })),
      totalMinutes: 0,
    });
  }
  return rows;
}

function DurationInput({ minutes, ...props }: { minutes: number } & ComponentProps<"input">) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current && input.current !== document.activeElement) input.current.value = displayedMinutes(minutes);
  }, [minutes]);
  return <input ref={input} defaultValue={displayedMinutes(minutes)} {...props} />;
}

const cellClass = "w-16 rounded-md border border-stone-300 bg-white px-2 py-1 text-right tabular-nums aria-invalid:border-red-700";
const unexpectedFailure = "The time could not be saved. Try again.";

export function WeekGrid({
  week,
  projects,
  people,
  personId,
}: {
  week: Week;
  projects: ProjectOption[];
  people: Person[] | null;
  personId: string;
}) {
  const router = useRouter();
  const [added, setAdded] = useState<NewRow[]>([]);
  const [newRowProjectId, setNewRowProjectId] = useState(projects[0]?.id ?? "");
  const [failedCell, setFailedCell] = useState<string>();
  const failed = useRef<string>(undefined);
  const saves = useRef(Promise.resolve());
  const savedCells = useRef(new Map<string, SavedCell>());
  const savedSinceRefresh = useRef(false);
  const problem = useFormProblem(["duration"] as const);
  const rows = rowsOf(week, added, projects, people, personId);

  function markFailed(key: string | undefined) {
    failed.current = key;
    setFailedCell(key);
  }

  async function store(row: Row, cell: Cell, input: HTMLInputElement, duration: string) {
    const key = cellKey(row, cell);
    const saved = savedCells.current.get(key) ?? { entry: cell.entry, duration: displayedMinutes(cell.totalMinutes) };
    if (duration === saved.duration) return;
    const details = { projectId: row.projectId, taskId: row.taskId, date: cell.date, duration };
    try {
      const client = browserClient().v1["time-entries"];
      const response = saved.entry
        ? await client[":id"].$put({ param: { id: saved.entry.id }, json: { ...details, note: saved.entry.note } })
        : await client.$post({ json: { ...details, personId: row.personId } });
      if (response.ok) {
        const { id, note, durationMinutes } = await response.json();
        const formatted = formatMinutes(durationMinutes ?? 0);
        savedCells.current.set(key, { entry: { id, note }, duration: formatted });
        savedSinceRefresh.current = true;
        if (input !== document.activeElement && input.value.trim() === duration) input.value = formatted;
        if (failed.current === key) {
          markFailed(undefined);
          problem.clear();
        }
      } else {
        markFailed(key);
        await problem.report(response, unexpectedFailure);
      }
    } catch {
      markFailed(key);
      problem.fail(unexpectedFailure);
    }
  }

  function save(row: Row, cell: Cell, input: HTMLInputElement) {
    const duration = input.value.trim();
    const saving = saves.current.then(() => store(row, cell, input, duration));
    saves.current = saving;
    void saving.then(() => {
      if (saves.current !== saving || !savedSinceRefresh.current) return;
      savedSinceRefresh.current = false;
      router.refresh();
    });
  }

  function saveOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") event.currentTarget.blur();
  }

  function addRow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const taskId = String(data.get("taskId")) || null;
    const rowPersonId = String(data.get("personId") ?? personId);
    setAdded((rows) => [...rows, { personId: rowPersonId, projectId: newRowProjectId, taskId }]);
  }

  const tasks = projects.find((project) => project.id === newRowProjectId)?.tasks ?? [];

  return (
    <div className="flex flex-col gap-6">
      {problem.formError}
      {problem.fieldError("duration")}
      {rows.length === 0 ? (
        <p className="text-sm text-stone-500">No time in this week yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-stone-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-stone-600">
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Project
                </th>
                {week.days.map(({ date }) => (
                  <th key={date} scope="col" className="px-2 py-2 text-right font-medium">
                    {columnFormat.format(new Date(`${date}T00:00:00Z`))}
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Total
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {row.label}
                  </th>
                  {row.cells.map((cell) => {
                    const label = `${row.label}, ${dayName(cell.date)}`;
                    return (
                      <td key={cell.date} className="px-2 py-2 text-right">
                        {cell.editable ? (
                          <DurationInput
                            minutes={cell.totalMinutes}
                            aria-label={label}
                            {...(failedCell === cellKey(row, cell) ? problem.describedBy("duration") : {})}
                            onBlur={(event) => save(row, cell, event.currentTarget)}
                            onKeyDown={saveOnEnter}
                            className={cellClass}
                          />
                        ) : (
                          <Link
                            href={`/time#day-${cell.date}`}
                            aria-label={label}
                            className="tabular-nums text-stone-600 underline decoration-stone-300 hover:text-stone-900"
                          >
                            {formatMinutes(cell.totalMinutes)}
                          </Link>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-3 py-2 text-right font-medium tabular-nums">{formatMinutes(row.totalMinutes)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-stone-200 text-stone-600">
                <th scope="row" className="px-3 py-2 text-left font-medium">
                  Total
                </th>
                {week.days.map(({ date, totalMinutes }) => (
                  <td key={date} className="px-2 py-2 text-right tabular-nums">
                    {formatMinutes(totalMinutes)}
                  </td>
                ))}
                <td className="px-3 py-2 text-right font-semibold tabular-nums text-stone-900">
                  {formatMinutes(week.totalMinutes)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <form onSubmit={addRow} aria-labelledby="add-row" className="flex flex-wrap items-end gap-3 text-sm">
        <h2 id="add-row" className="basis-full text-lg font-semibold tracking-tight">
          Add a row
        </h2>
        {people && (
          <label className="flex flex-col gap-1 font-medium">
            Person
            <PersonSelect
              people={people}
              defaultValue={personId}
              className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal"
            />
          </label>
        )}
        <label className="flex flex-col gap-1 font-medium">
          Project
          <select
            value={newRowProjectId}
            onChange={(event) => setNewRowProjectId(event.target.value)}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal"
          >
            {projects.length === 0 && <option value="">Add a project first</option>}
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-medium">
          Task
          <TaskSelect
            key={newRowProjectId}
            tasks={tasks}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal"
          />
        </label>
        <button
          type="submit"
          disabled={!newRowProjectId}
          className="rounded-md bg-stone-900 px-3 py-2 font-medium text-white hover:bg-stone-700 disabled:opacity-60"
        >
          Add row
        </button>
      </form>
    </div>
  );
}
