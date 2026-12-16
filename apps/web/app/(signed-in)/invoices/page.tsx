import Link from "next/link";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { formatDate, formatMoney, formatPeriod } from "@huygen/api/format";
import { LocalTodayRedirect } from "@/lib/local-today-redirect";
import { Refusal, refusalOf } from "@/lib/refusal";
import { previousMonth } from "@/lib/period";
import { CreateDraftInvoiceForm } from "./create-draft-invoice-form";
import { peppolStatusLabels } from "./peppol-status-labels";
import { progressLabels } from "./invoice-labels";

const kindLabels = { credited: "Credited", credit_note: "Credit note" } as const;

const progressBadgeClass = {
  draft: "bg-stone-100 text-stone-600",
  finalised: "bg-stone-100 text-stone-600",
  sent: "bg-emerald-50 text-emerald-800",
  paid: "bg-sky-50 text-sky-800",
  overdue: "bg-red-50 text-red-800",
} as const;

const filters = [
  { progress: undefined, label: "All" },
  { progress: "open", label: "Open" },
  { progress: "overdue", label: "Overdue" },
] as const;

type ProgressFilter = (typeof filters)[number]["progress"];

function progressFilterOf(value: string | undefined): ProgressFilter {
  return value === "open" || value === "overdue" ? value : undefined;
}

const emptyMessages = {
  all: "No invoices yet.",
  open: "No open invoices.",
  overdue: "No overdue invoices.",
} as const;

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { today, progress: requested, ...others } = await searchParams;
  const progress = progressFilterOf(requested);
  if (!today) {
    const kept = new URLSearchParams(Object.entries(others).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]])));
    if (progress) kept.set("progress", progress);
    const query = kept.toString();
    return <LocalTodayRedirect path={query ? `/invoices?${query}` : "/invoices"} loadingMessage="Loading invoices" />;
  }
  const api = await serverClient();
  const [invoicesResponse, clientsResponse] = await Promise.all([
    api.v1.invoices.$get({ query: progress ? { today, progress } : { today } }),
    api.v1.clients.$get(),
  ]);
  const refusal = await refusalOf(invoicesResponse);
  if (refusal) return <Refusal title="Invoices" message={refusal} />;
  if (!invoicesResponse.ok || !clientsResponse.ok) return redirectToSignIn();
  const { invoices } = await invoicesResponse.json();
  const { clients } = await clientsResponse.json();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-8 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
      <CreateDraftInvoiceForm
        clients={clients.map(({ id, name }) => ({ id, name }))}
        period={previousMonth(new Date())}
      />
      <nav aria-label="Filter invoices" className="flex gap-2 text-sm">
        {filters.map((filter) => (
          <Link
            key={filter.label}
            href={filter.progress ? `/invoices?progress=${filter.progress}&today=${today}` : `/invoices?today=${today}`}
            aria-current={filter.progress === progress ? "page" : undefined}
            className="rounded-md border border-stone-300 px-3 py-1 hover:bg-stone-100 aria-[current=page]:bg-stone-900 aria-[current=page]:text-white"
          >
            {filter.label}
          </Link>
        ))}
      </nav>
      {invoices.length === 0 ? (
        <p className="text-sm text-stone-500">{emptyMessages[progress ?? "all"]}</p>
      ) : (
        <ul aria-label="Invoices" className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white">
          {invoices.map((invoice) => (
            <li key={invoice.id}>
              <Link
                href={`/invoices/${invoice.id}`}
                className="flex items-baseline justify-between gap-4 px-4 py-3 text-sm hover:bg-stone-50"
              >
                <span>
                  {invoice.number && <span className="font-medium tabular-nums">{invoice.number} · </span>}
                  <span className="font-medium">{invoice.client.name}</span>
                  <span className="text-stone-500"> · {formatPeriod(invoice.period)}</span>
                  {invoice.invoiceDate && (
                    <span className="text-stone-500"> · Invoice date {formatDate(invoice.invoiceDate)}</span>
                  )}
                  <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${progressBadgeClass[invoice.progress]}`}>
                    {progressLabels[invoice.progress]}
                  </span>
                  {(invoice.status === "credited" || invoice.status === "credit_note") && (
                    <span className="ml-1 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">
                      {kindLabels[invoice.status]}
                    </span>
                  )}
                  {invoice.peppolStatus && (
                    <span className="ml-1 rounded bg-sky-50 px-1.5 py-0.5 text-xs text-sky-800">
                      Peppol: {peppolStatusLabels[invoice.peppolStatus]}
                    </span>
                  )}
                </span>
                <span className="font-medium whitespace-nowrap tabular-nums">{formatMoney(invoice.total)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
