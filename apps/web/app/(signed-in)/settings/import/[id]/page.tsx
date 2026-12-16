import Link from "next/link";
import { serverClient } from "@/lib/api";
import { redirectToSignIn } from "@/lib/sign-in";
import { Refusal, refusalOf } from "@/lib/refusal";
import { ChooseDateOrder } from "./choose-date-order";
import { plural } from "../plural";
import { ChoosePerson } from "./choose-person";
import { ConfirmImport } from "./confirm-import";
import { outcomeLabels } from "./outcome-labels";
import { ProjectRates } from "./project-rates";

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

function warningTexts(tool: string) {
  return {
    fixed_fee: "is a fixed fee project. Its time comes over at rate 0.",
    without_rate: "has no hourly rate. Its time comes over at rate 0.",
    running_timer: `has a running timer. It is skipped; stop it in ${tool} and import again to bring it over.`,
  } as const;
}

type WarningKind = keyof ReturnType<typeof warningTexts>;

function Warnings({ tool, warnings }: { tool: string; warnings: { kind: WarningKind; projectName: string; clientName: string }[] }) {
  if (warnings.length === 0) return null;
  const texts = warningTexts(tool);
  return (
    <section aria-label="Warnings" className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold tracking-tight">Warnings</h2>
      <ul className="flex flex-col gap-1 text-sm">
        {warnings.map(({ kind, projectName, clientName }, index) => (
          <li key={index}>
            {projectName} <span className="text-stone-500">· {clientName}</span> {texts[kind]}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function ImportPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const response = await (await serverClient()).v1.imports[":id"].$get({ param: { id } });
  const refusal = await refusalOf(response);
  if (refusal) return <Refusal title="Import" message={refusal} />;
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
        <h1 className="text-2xl font-semibold tracking-tight">Import from {preview.tool}</h1>
        <p className="text-sm text-stone-600">
          Nothing is written until you confirm. Clients, projects and tasks that already exist are used as they are; an earlier
          import is never imported twice.
        </p>
      </div>
      {preview.dateOrder && <ChooseDateOrder id={preview.id} choices={preview.dateOrder.choices} chosen={preview.dateOrder.chosen} />}
      {preview.people.length > 1 && (
        <ChoosePerson id={preview.id} people={preview.people} person={preview.person} source={preview.source === "csv" ? "the file" : preview.tool} />
      )}
      {preview.billingSettingsHidden && (
        <p className="text-sm text-stone-600">
          Harvest does not show a token without admin rights how a project bills or whether it is a fixed fee project. Projects get
          your own rate and the task rates of your assignments; import with an admin token to bring them over as Harvest bills them.
        </p>
      )}
      {preview.projectRates.length > 0 && <ProjectRates key={JSON.stringify(preview.projectRates)} id={preview.id} projectRates={preview.projectRates} />}
      <Warnings tool={preview.tool} warnings={preview.warnings} />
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
        summary={`${plural(counts.timeEntries.new, "time entry", "time entries")} will be added to your time. Time invoiced in ${preview.tool} comes over locked and is never invoiced again.`}
        numbering={preview.invoiceNumbering}
      />
    </main>
  );
}
