import Link from "next/link";
import { formatDate } from "@huygen/api/format";
import { serverClient } from "@/lib/api";
import { redirectToSignIn } from "@/lib/sign-in";
import { HarvestImportForm } from "./harvest-import-form";
import { UndoImport } from "./undo-import";

const sourceNames = { harvest: "Harvest" } as const;

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export default async function ImportPage() {
  const response = await (await serverClient()).v1.imports.$get();
  if (!response.ok) return redirectToSignIn();
  const { imports } = await response.json();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <Link href="/settings" className="text-sm text-stone-600 hover:text-stone-900">
          Settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Import</h1>
        <p className="text-sm text-stone-600">
          Bring your clients, projects, tasks and time over from Harvest. Huygen fetches them once and shows you what it will
          create before it writes anything.
        </p>
      </div>
      <HarvestImportForm />
      {imports.length > 0 && (
        <section aria-label="Past imports" className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold tracking-tight">Past imports</h2>
          <ul className="flex flex-col divide-y divide-stone-200 text-sm">
            {imports.map(({ id, source, confirmedAt, counts }) => (
              <li key={id} className="flex flex-col gap-1 py-2">
                <span className="font-medium">
                  {sourceNames[source]} · {formatDate(new Date(confirmedAt))}
                </span>
                <span className="text-stone-600">
                  {plural(counts.clients.new, "new client", "new clients")}, {plural(counts.projects.new, "new project", "new projects")},{" "}
                  {plural(counts.tasks.new, "new task", "new tasks")} and {plural(counts.timeEntries.new, "time entry", "time entries")}
                </span>
                <UndoImport
                  id={id}
                  description="Undoing removes the time entries, tasks, projects and clients this import created. Clients, projects and tasks that were already in Huygen stay. You can import again afterwards."
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
