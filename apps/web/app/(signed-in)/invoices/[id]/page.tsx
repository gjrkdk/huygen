import Link from "next/link";
import { notFound } from "next/navigation";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { formatDate, formatMinutes, formatMoney, formatPeriod } from "@huygen/api/format";
import { DeleteDraftInvoice } from "./delete-draft-invoice";
import { InvoiceLineActions } from "./invoice-line-actions";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const response = await (await serverClient()).v1.invoices[":id"].$get({ param: { id } });
  if (response.status === 404) notFound();
  if (!response.ok) return redirectToSignIn();
  const invoice = await response.json();
  const lineIds = invoice.lines.map((line) => line.id);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8 px-6 py-12">
      <div className="flex flex-col gap-1">
        <Link href="/invoices" className="text-sm text-stone-600 hover:text-stone-900">
          ← Invoices
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Draft invoice for {invoice.client.name}</h1>
        <p className="text-sm text-stone-600">
          {formatPeriod(invoice.period)} · No invoice number yet; a draft gets one when it is finalised.
        </p>
      </div>
      <a
        href={`/v1/invoices/${invoice.id}/pdf`}
        download
        className="self-start rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700"
      >
        Download PDF
      </a>
      <table className="w-full text-left text-sm">
        <thead className="border-b border-stone-300 text-stone-600">
          <tr>
            <th className="py-2 font-medium">Description</th>
            <th className="py-2 text-right font-medium">Hours</th>
            <th className="py-2 text-right font-medium">Rate</th>
            <th className="py-2 text-right font-medium">VAT</th>
            <th className="py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        {invoice.lines.map((line) => (
          <tbody
            key={line.id}
            aria-label={`${line.description} at ${formatMoney(line.rate)}`}
            className="border-b border-stone-200"
          >
            <tr>
              <td className="pt-3">
                <div className="font-medium">{line.description}</div>
                {line.original && (
                  <div className="text-stone-600">
                    edited, was {formatMinutes(line.original.minutes)} at {formatMoney(line.original.rate)}
                  </div>
                )}
              </td>
              <td className="pt-3 text-right tabular-nums">{formatMinutes(line.minutes)}</td>
              <td className="pt-3 text-right tabular-nums">{formatMoney(line.rate)}</td>
              <td className="pt-3 text-right tabular-nums">{line.vatRate}%</td>
              <td className="pt-3 text-right font-medium tabular-nums">{formatMoney(line.amount)}</td>
            </tr>
            {line.entries.map((entry) => (
              <tr key={entry.id} className="text-stone-500">
                <td className="py-1 pl-4">
                  {formatDate(entry.date)}
                  {entry.note && ` · ${entry.note}`}
                </td>
                <td className="py-1 text-right tabular-nums">{formatMinutes(entry.durationMinutes)}</td>
                <td colSpan={3} />
              </tr>
            ))}
            <tr>
              <td colSpan={5} className="pt-2 pb-3">
                <InvoiceLineActions invoiceId={invoice.id} line={line} lineIds={lineIds} />
              </td>
            </tr>
          </tbody>
        ))}
      </table>
      <dl className="ml-auto grid w-72 grid-cols-2 gap-y-1 text-sm">
        <dt className="text-stone-600">Subtotal</dt>
        <dd className="text-right tabular-nums">{formatMoney(invoice.totals.subtotal)}</dd>
        {invoice.totals.vat.map((vat) => (
          <div key={vat.rate} className="contents">
            <dt className="text-stone-600">
              VAT {vat.rate}% over {formatMoney(vat.base)}
            </dt>
            <dd className="text-right tabular-nums">{formatMoney(vat.amount)}</dd>
          </div>
        ))}
        <dt className="border-t border-stone-300 pt-1 font-semibold">Total</dt>
        <dd className="border-t border-stone-300 pt-1 text-right font-semibold tabular-nums">
          {formatMoney(invoice.totals.total)}
        </dd>
      </dl>
      <DeleteDraftInvoice invoiceId={invoice.id} />
    </main>
  );
}
