import Link from "next/link";
import { notFound } from "next/navigation";
import { redirectToSignIn } from "@/lib/sign-in";
import { Refusal, refusalOf } from "@/lib/refusal";
import { serverClient } from "@/lib/api";
import { LocalTodayRedirect } from "@/lib/local-today-redirect";
import { formatDate, formatLanguage, formatLinePrice, formatLineQuantity, formatMinutes, formatMoney, formatPeriod, formatRatesPerEuro } from "@huygen/api/format";
import { AddInvoiceLineForm } from "./add-invoice-line-form";
import { CreditInvoice } from "./credit-invoice";
import { DeleteDraftInvoice } from "./delete-draft-invoice";
import { DraftDatesForm } from "./draft-dates-form";
import { EmailInvoice } from "./email-invoice";
import { FinaliseDraftInvoice } from "./finalise-draft-invoice";
import { InvoicePayment } from "./invoice-payment";
import { InvoiceSends } from "./invoice-sends";
import { InvoiceLineActions } from "./invoice-line-actions";
import { peppolBlockReason, peppolSectionsOf } from "./peppol-block-reason";
import { PeppolRecipientNotice } from "./peppol-recipient";
import { progressLabels } from "../invoice-labels";
import { PeppolSendingPanel } from "./peppol-sending";
import { TakeTimeEntryOff } from "./take-time-entry-off";

export default async function InvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ today?: string }>;
}) {
  const { id } = await params;
  const { today } = await searchParams;
  if (!today) return <LocalTodayRedirect path={`/invoices/${id}`} loadingMessage="Loading invoice" />;
  const api = await serverClient();
  const response = await api.v1.invoices[":id"].$get({ param: { id }, query: { today } });
  const refusal = await refusalOf(response);
  if (refusal) return <Refusal title="Invoice" message={refusal} />;
  if (response.status === 404) notFound();
  if (!response.ok) return redirectToSignIn();
  const firstRead = await response.json();
  const isDraft = firstRead.status === "draft";
  const connectionResponse = isDraft ? null : await api.v1.workspace["peppol-connection"].$get();
  const connection = connectionResponse?.ok ? await connectionResponse.json() : null;
  const peppolSections = peppolSectionsOf(isDraft, connection?.available ?? false, firstRead.eInvoiceFormat);
  const [recipientResponse, sendingResponse, emailResponse] = await Promise.all([
    peppolSections.recipient ? api.v1.invoices[":id"]["peppol-recipient"].$get({ param: { id } }) : null,
    peppolSections.sending ? api.v1.invoices[":id"]["peppol-sending"].$get({ param: { id } }) : null,
    isDraft ? null : api.v1.invoices[":id"].email.$get({ param: { id } }),
  ]);
  const email = emailResponse?.ok ? await emailResponse.json() : null;
  const peppolRecipient = recipientResponse?.ok ? await recipientResponse.json() : null;
  const sending = sendingResponse?.ok ? await sendingResponse.json() : null;
  const deliveredNotYetShown = sending?.status === "delivered" && !firstRead.sends.some((send) => send.method === "peppol");
  const refreshedResponse = deliveredNotYetShown ? await api.v1.invoices[":id"].$get({ param: { id }, query: { today } }) : null;
  const invoice = refreshedResponse?.ok ? await refreshedResponse.json() : firstRead;
  const peppolBlockedBecause = peppolBlockReason(invoice.status === "credited", (sending?.history.length ?? 0) > 0, connection?.status === "verified", invoice.eInvoice, peppolRecipient?.identifier ?? null);
  const title = {
    draft: "Draft invoice",
    finalised: `Invoice ${invoice.number}`,
    credited: `Invoice ${invoice.number}`,
    credit_note: `Credit note ${invoice.number}`,
  }[invoice.status];
  const dates = `Invoice date ${formatDate(invoice.datesThatApply.invoiceDate)}, due date ${formatDate(invoice.datesThatApply.dueDate)}.`;
  const lineIds = invoice.lines.map((line) => line.id);
  const rateIsFixed = invoice.taxTreatment.kind !== "standard";

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8 px-6 py-12">
      <div className="flex flex-col gap-1">
        <Link href="/invoices" className="text-sm text-stone-600 hover:text-stone-900">
          ← Invoices
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          {title} for {invoice.client.name}
        </h1>
        <p className="text-sm text-stone-600">
          {formatPeriod(invoice.period)} ·{" "}
          {invoice.status === "draft" && "No invoice number yet; a draft gets one when it is finalised."}
          {invoice.status === "finalised" && `${progressLabels[invoice.progress]}. ${dates}`}
          {invoice.creditNote && (
            <>
              {progressLabels[invoice.progress]}. Credited by{" "}
              <Link href={`/invoices/${invoice.creditNote.id}`} className="font-medium text-stone-900 underline">
                credit note {invoice.creditNote.number}
              </Link>
              . {dates}
            </>
          )}
          {invoice.creditedInvoice && (
            <>
              {progressLabels[invoice.progress]}. Credits{" "}
              <Link href={`/invoices/${invoice.creditedInvoice.id}`} className="font-medium text-stone-900 underline">
                invoice {invoice.creditedInvoice.number}
              </Link>{" "}
              of {formatDate(invoice.creditedInvoice.invoiceDate)} in full. Credit note date{" "}
              {formatDate(invoice.datesThatApply.invoiceDate)}.
            </>
          )}
        </p>
        <p className="text-sm text-stone-600">
          Language: {formatLanguage(invoice.language)}
          {isDraft && ", the client's invoice language until the draft is finalised"}
        </p>
        <p className="text-sm text-stone-600">Currency: {invoice.currency}</p>
      </div>
      {(invoice.taxMention || invoice.vatNumbers.seller || invoice.vatNumbers.client) && (
        <div aria-label="Tax" className="flex flex-col gap-1 text-sm">
          {invoice.taxMention && <p>{invoice.taxMention}</p>}
          {invoice.vatNumbers.seller && <p className="text-stone-600">Your VAT number {invoice.vatNumbers.seller}</p>}
          {invoice.vatNumbers.client && <p className="text-stone-600">Client VAT number {invoice.vatNumbers.client}</p>}
        </div>
      )}
      <div className="flex gap-2">
        <a
          href={`/v1/invoices/${invoice.id}/pdf?today=${today}`}
          download
          className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700"
        >
          Download PDF
        </a>
        {invoice.eInvoice && (
          <a
            href={`/v1/invoices/${invoice.id}/xml`}
            download
            className="rounded-md border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-100"
          >
            {invoice.eInvoiceFormat === "xrechnung-3" ? "Download XRechnung" : "Download XML"}
          </a>
        )}
      </div>
      {isDraft && invoice.eInvoiceFormat === "xrechnung-3" && invoice.sellerContactMissing && (
        <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
          The XRechnung will miss your contact name, phone or e-mail, which XRechnung requires. Add them in{" "}
          <Link href="/settings" className="font-medium underline">
            settings
          </Link>
          .
        </p>
      )}
      {!isDraft && <InvoiceSends invoiceId={invoice.id} sends={invoice.sends} />}
      {email && <EmailInvoice invoiceId={invoice.id} email={email} />}
      {(invoice.status === "finalised" || invoice.status === "credited") && (
        <InvoicePayment invoiceId={invoice.id} paidOn={invoice.paidOn} today={today} />
      )}
      {peppolRecipient && <PeppolRecipientNotice recipient={peppolRecipient} clientName={invoice.client.name} />}
      {sending && <PeppolSendingPanel invoiceId={invoice.id} sending={sending} blockedBecause={peppolBlockedBecause} alwaysShowReason={invoice.status === "credited"} />}
      <table className="w-full text-left text-sm">
        <thead className="border-b border-stone-300 text-stone-600">
          <tr>
            <th className="py-2 font-medium">Description</th>
            <th className="py-2 text-right font-medium">Quantity</th>
            <th className="py-2 text-right font-medium">Price</th>
            <th className="py-2 text-right font-medium">{invoice.taxName}</th>
            <th className="py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        {invoice.lines.map((line) => (
          <tbody
            key={line.id}
            aria-label={`${line.description} at ${formatLinePrice(line)}`}
            className="border-b border-stone-200"
          >
            <tr>
              <td className="pt-3">
                <div className="font-medium">{line.description}</div>
                {line.kind === "time" && line.original && (
                  <div className="text-stone-600">
                    edited, was {formatMinutes(line.original.minutes)} at {formatMoney(line.original.rate)}
                  </div>
                )}
              </td>
              <td className="pt-3 text-right tabular-nums">{formatLineQuantity(line)}</td>
              <td className="pt-3 text-right tabular-nums">{formatLinePrice(line)}</td>
              <td className="pt-3 text-right tabular-nums">{line.vatRate}%</td>
              <td className="pt-3 text-right font-medium tabular-nums">{formatMoney(line.amount)}</td>
            </tr>
            {line.kind === "time" && line.entries.map((entry) => (
              <tr key={entry.id} className="text-stone-500">
                <td className="py-1 pl-4">
                  {formatDate(entry.date)}
                  {entry.note && ` · ${entry.note}`}
                  {entry.person && ` · ${entry.person}`}
                </td>
                <td className="py-1 text-right tabular-nums">{formatMinutes(entry.invoicedMinutes)}</td>
                <td colSpan={3} className="py-1 text-right">
                  {isDraft && <TakeTimeEntryOff invoiceId={invoice.id} timeEntryId={entry.id} today={today} />}
                </td>
              </tr>
            ))}
            <tr>
              <td colSpan={5} className="pt-2 pb-3">
                {isDraft && (
                  <InvoiceLineActions invoiceId={invoice.id} line={line} lineIds={lineIds} rateIsFixed={rateIsFixed} today={today} />
                )}
              </td>
            </tr>
          </tbody>
        ))}
      </table>
      <dl className="ml-auto grid w-full max-w-md grid-cols-[1fr_auto] gap-y-1 text-sm [&_dd]:pl-6">
        <dt className="text-stone-600">Subtotal</dt>
        <dd className="text-right tabular-nums">{formatMoney(invoice.totals.subtotal)}</dd>
        {invoice.totals.vat.map((vat) => (
          <div key={`${vat.category}-${vat.rate}`} className="contents">
            <dt className="text-stone-600">
              {invoice.taxMention ?? `${invoice.taxName} ${vat.rate}% over ${formatMoney(vat.base)}`}
            </dt>
            <dd className="text-right tabular-nums">{formatMoney(vat.amount)}</dd>
          </div>
        ))}
        <dt className="border-t border-stone-300 pt-1 font-semibold">Total</dt>
        <dd className="border-t border-stone-300 pt-1 text-right font-semibold tabular-nums">
          {formatMoney(invoice.totals.total)}
        </dd>
        {invoice.nationalVat && (
          <>
            <dt className="text-stone-600">
              {invoice.taxName} in {invoice.nationalVat.amount.currency}
              {invoice.nationalVat.estimate ? ", estimated" : ""} at {formatRatesPerEuro(invoice.nationalVat.ratesPerEuro)},{" "}
              {invoice.nationalVat.rateSource === "manual" ? "rate entered by hand for" : "ECB rate of"}{" "}
              {formatDate(invoice.nationalVat.rateDate)}
            </dt>
            <dd className="text-right tabular-nums">{formatMoney(invoice.nationalVat.amount)}</dd>
          </>
        )}
      </dl>
      {isDraft && (
        <>
          <AddInvoiceLineForm invoiceId={invoice.id} currency={invoice.currency} rateIsFixed={rateIsFixed} today={today} />
          <DraftDatesForm draft={invoice} today={today} />
          <FinaliseDraftInvoice
            invoiceId={invoice.id}
            datesThatApply={invoice.datesThatApply}
            laterInvoice={invoice.laterInvoice}
            clientNeedsVatNumber={invoice.taxTreatment.kind === "reverse_charge" && !invoice.vatNumbers.client}
          />
          <DeleteDraftInvoice invoiceId={invoice.id} />
        </>
      )}
      {invoice.status === "finalised" && invoice.number && <CreditInvoice invoiceId={invoice.id} number={invoice.number} />}
    </main>
  );
}
