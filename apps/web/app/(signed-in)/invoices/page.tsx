import Link from "next/link";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { formatDate, formatMoney, formatPeriod } from "@huygen/api/format";
import { previousMonth } from "@/lib/period";
import { CreateDraftInvoiceForm } from "./create-draft-invoice-form";
import { peppolStatusLabels } from "./peppol-status-labels";
import { sendStatusLabels } from "./send-labels";

const statusLabels = { draft: "Draft", finalised: "Finalised", credited: "Credited", credit_note: "Credit note" } as const;

export default async function InvoicesPage() {
  const api = await serverClient();
  const [invoicesResponse, clientsResponse] = await Promise.all([api.v1.invoices.$get(), api.v1.clients.$get()]);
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
      {invoices.length === 0 ? (
        <p className="text-sm text-stone-500">No invoices yet.</p>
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
                  <span className="ml-2 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">
                    {statusLabels[invoice.status]}
                  </span>
                  {invoice.sendStatus === "sent" && (
                    <span className="ml-1 rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-800">
                      {sendStatusLabels.sent}
                    </span>
                  )}
                  {invoice.peppolStatus && (
                    <span className="ml-1 rounded bg-sky-50 px-1.5 py-0.5 text-xs text-sky-800">
                      Peppol: {peppolStatusLabels[invoice.peppolStatus]}
                    </span>
                  )}
                </span>
                <span className="font-medium tabular-nums">{formatMoney(invoice.total)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
