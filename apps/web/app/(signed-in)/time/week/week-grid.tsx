"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { formatMinutes } from "@huygen/api/format";
import { useFormProblem } from "@/lib/form-problem";
import type { ProjectOption } from "../project-option";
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
    project: { id: string; name: string; client: { name: string } };
    task: { id: string; name: string } | null;
    cells: Cell[];
    totalMinutes: number;
  }[];
}

interface Row {
  key: string;
  projectId: string;
  taskId: string | null;
  label: string;
  cells: Cell[];
  totalMinutes: number;
}

const columnFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function dayName(date: string) {
  return dayFormat.format(new Date(`${date}T00:00:00Z`)).replace(",", "");
}

function rowKey(projectId: string, taskId: string | null) {
  return `${projectId}/${taskId ?? ""}`;
}

function displayedMinutes(minutes: number) {
  return minutes === 0 ? "" : formatMinutes(minutes);
}

function rowsOf(week: Week, added: { projectId: string; taskId: string | null }[], projects: ProjectOption[]): Row[] {
  const rows: Row[] = week.rows.map(({ project, task, cells, totalMinutes }) => ({
    key: rowKey(project.id, task?.id ?? null),
    projectId: project.id,
    taskId: task?.id ?? null,
    label: [`${project.name} · ${project.client.name}`, task?.name].filter(Boolean).join(", "),
    cells,
    totalMinutes,
  }));
  for (const { projectId, taskId } of added) {
    const key = rowKey(projectId, taskId);
    if (rows.some((row) => row.key === key)) continue;
    const project = projects.find(({ id }) => id === projectId);
    const task = project?.tasks.find(({ id }) => id === taskId);
    rows.push({
      key,
      projectId,
      taskId,
      label: [project?.label, task?.name].filter(Boolean).join(", "),
      cells: week.days.map(({ date }) => ({ date, totalMinutes: 0, editable: true, entry: null })),
      totalMinutes: 0,
    });
  }
  return rows;
}

const cellClass = "w-16 rounded-md border border-stone-300 bg-white px-2 py-1 text-right tabular-nums aria-invalid:border-red-700";
const unexpectedFailure = "The time could not be saved. Try again.";

export function WeekGrid({ week, projects }: { week: Week; projects: ProjectOption[] }) {
  const router = useRouter();
  const [added, setAdded] = useState<{ projectId: string; taskId: string | null }[]>([]);
  const [newRowProjectId, setNewRowProjectId] = useState(projects[0]?.id ?? "");
  const [failedCell, setFailedCell] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const problem = useFormProblem(["duration"] as const);
  const rows = rowsOf(week, added, projects);
  const busy = saving || refreshing;

  async function save(row: Row, cell: Cell, input: HTMLInputElement) {
    const duration = input.value.trim();
    if (busy || duration === displayedMinutes(cell.totalMinutes)) return;
    const cellKey = `${row.key}/${cell.date}`;
    const details = { projectId: row.projectId, taskId: row.taskId, date: cell.date, duration };
    setSaving(true);
    problem.clear();
    setFailedCell(undefined);
    try {
      const client = browserClient().v1["time-entries"];
      const response = cell.entry
        ? await client[":id"].$put({ param: { id: cell.entry.id }, json: { ...details, note: cell.entry.note } })
        : await client.$post({ json: details });
      if (response.ok) {
        input.value = formatMinutes((await response.json()).durationMinutes ?? 0);
        startRefresh(() => router.refresh());
      } else {
        setFailedCell(cellKey);
        await problem.report(response, unexpectedFailure);
      }
    } catch {
      setFailedCell(cellKey);
      problem.fail(unexpectedFailure);
    } finally {
      setSaving(false);
    }
  }

  function saveOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") event.currentTarget.blur();
  }

  function addRow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const taskId = String(new FormData(event.currentTarget).get("taskId")) || null;
    setAdded((rows) => [...rows, { projectId: newRowProjectId, taskId }]);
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
                    const cellKey = `${row.key}/${cell.date}`;
                    return (
                      <td key={cell.date} className="px-2 py-2 text-right">
                        {cell.editable ? (
                          <input
                            key={cell.totalMinutes}
                            aria-label={label}
                            {...(failedCell === cellKey ? problem.describedBy("duration") : {})}
                            defaultValue={displayedMinutes(cell.totalMinutes)}
                            readOnly={busy}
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
