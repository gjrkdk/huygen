import Link from "next/link";
import { CsvImportForm } from "./csv-import-form";
import { HarvestImportForm } from "./harvest-import-form";

export default function ImportPage() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <Link href="/settings" className="text-sm text-stone-600 hover:text-stone-900">
          Settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Import</h1>
        <p className="text-sm text-stone-600">
          Bring your clients, projects, tasks and time over from Harvest or from the CSV export of another tool. Huygen reads
          them once and shows you what it will create before it writes anything.
        </p>
      </div>
      <HarvestImportForm />
      <CsvImportForm />
    </main>
  );
}
