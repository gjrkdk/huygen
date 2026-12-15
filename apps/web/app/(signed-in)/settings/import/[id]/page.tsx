import Link from "next/link";
import { serverClient } from "@/lib/api";
import { redirectToSignIn } from "@/lib/sign-in";
import { ChoosePerson } from "./choose-person";
import { ConfirmImport } from "./confirm-import";
import { outcomeLabels } from "./outcome-labels";

interface Named {
  name: string;
  clientName?: string;
  outcome: keyof typeof outcomeLabels;
}

function RecordList({ title, records }: { title: string; records: Named[] }) {
  if (records.length === 0) return null;
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <ul className="flex flex-col divide-y divide-stone-200 text-sm">
        {records.map((record, index) => (
          <li key={index} className="flex items-baseline justify-between gap-3 py-2">
            <span>
              {record.name}
              {record.clientName && <span className="text-stone-500"> · {record.clientName}</span>}
            </span>
            <span className="text-stone-600">{outcomeLabels[record.outcome]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const warningTexts = {
  fixed_fee: "is a fixed fee project. Its time comes over at rate 0.",
  without_rate: "has no hourly rate. Its time comes over at rate 0.",
  running_timer: "has a running timer. It is skipped; stop it in Harvest and import again to bring it over.",
} as const;

function Warnings({ warnings }: { warnings: { kind: keyof typeof warningTexts; projectName: string; clientName: string }[] }) {
  if (warnings.length === 0) return null;
  return (
    <section aria-label="Warnings" className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold tracking-tight">Warnings</h2>
      <ul className="flex flex-col gap-1 text-sm">
        {warnings.map(({ kind, projectName, clientName }, index) => (
          <li key={index}>
            {projectName} <span className="text-stone-500">· {clientName}</span> {warningTexts[kind]}
          </li>
        ))}
      </ul>
    </section>
  );
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export default async function ImportPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const response = await (await serverClient()).v1.imports[":id"].$get({ param: { id } });
  if (!response.ok && (response.status as number) === 404) {
    const { error } = (await response.json()) as unknown as { error: string };
    return (
      <main className="mx-auto flex max-w-xl flex-col gap-4 px-6 py-12">
        <h1 className="text-2xl font-semibold tracking-tight">Import</h1>
        <p className="text-sm text-stone-600">{error}</p>
        <Link href="/settings/import" className="self-start text-sm font-medium underline">
          Start an import
        </Link>
      </main>
    );
  }
  if (!response.ok) return redirectToSignIn();
  const preview = await response.json();
  const { counts } = preview;

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <Link href="/settings/import" className="text-sm text-stone-600 hover:text-stone-900">
          Import
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Import from Harvest</h1>
        <p className="text-sm text-stone-600">
          Nothing is written until you confirm. Clients, projects and tasks that already exist are used as they are; an earlier
          import is never imported twice.
        </p>
      </div>
      {preview.people.length > 1 && <ChoosePerson id={preview.id} people={preview.people} person={preview.person} />}
      {preview.billingSettingsHidden && (
        <p className="text-sm text-stone-600">
          Harvest does not show a token without admin rights how a project bills or whether it is a fixed fee project. Projects get
          your own rate and the task rates of your assignments; import with an admin token to bring them over as Harvest bills them.
        </p>
      )}
      <Warnings warnings={preview.warnings} />
      <table className="text-sm">
        <caption className="sr-only">What the import creates</caption>
        <thead>
          <tr className="text-left text-stone-600">
            <th className="py-1 font-medium">Kind</th>
            <th className="py-1 font-medium">New</th>
            <th className="py-1 font-medium">Existing</th>
            <th className="py-1 font-medium">Imported before</th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ["Clients", counts.clients],
              ["Projects", counts.projects],
              ["Tasks", counts.tasks],
              ["Time entries", { ...counts.timeEntries, matched: null }],
            ] as const
          ).map(([kind, count]) => (
            <tr key={kind}>
              <th scope="row" className="py-1 text-left font-medium">
                {kind}
              </th>
              <td className="py-1">{count.new}</td>
              <td className="py-1">{count.matched}</td>
              <td className="py-1">{count.importedBefore}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <RecordList title="Clients" records={preview.clients} />
      <RecordList title="Projects" records={preview.projects} />
      <RecordList title="Tasks" records={preview.tasks} />
      <ConfirmImport
        id={preview.id}
        summary={`${plural(counts.timeEntries.new, "time entry", "time entries")} will be added to your time. Time invoiced in Harvest comes over locked and is never invoiced again.`}
        numbering={preview.invoiceNumbering}
      />
    </main>
  );
}
