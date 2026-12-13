import type { Transaction } from "@huygen/db";
import { addDays, isCalendarDate } from "../calendar-date";
import { sellerDetailsOf } from "../identity/workspace-settings";
import { rejectInvalid } from "../invalid-input";
import { clientDetailsOf } from "../tracking/client";
import { latestKnownRate } from "./exchange-rate";
import type { Invoice } from "./invoice-store";
import { nationalVatOf, type RateOf } from "./national-vat";
import { taxMentionOf, taxNameOn } from "./tax";

export interface ChosenDates {
  invoiceDate: string | null;
  dueDate: string | null;
}

export function validatedToday(today: string) {
  rejectInvalid({ today: isCalendarDate(today) ? undefined : "Give today's date, such as 2026-12-10." });
  return today;
}

export function datesThatApply({ invoiceDate, dueDate }: ChosenDates, paymentTermDays: number, today: string) {
  const invoiceDateThatApplies = invoiceDate ?? today;
  return { invoiceDate: invoiceDateThatApplies, dueDate: dueDate ?? addDays(invoiceDateThatApplies, paymentTermDays) };
}

export function latestKnownRateIn(transaction: Transaction): RateOf {
  return (request) => latestKnownRate(transaction, request);
}

export async function partiesAndDatesOf(
  transaction: Transaction,
  workspaceId: string,
  invoice: Invoice,
  today: string,
  rateOf = latestKnownRateIn(transaction),
) {
  const seller = await sellerDetailsOf(transaction, workspaceId);
  const client = await clientDetailsOf(transaction, workspaceId, invoice.client.id);
  const paymentTermDays = client.paymentTermDays ?? seller.paymentTermDays;
  const dates = datesThatApply(invoice, paymentTermDays, today);
  return {
    seller,
    client,
    taxName: invoice.status === "draft" ? taxNameOn(seller, invoice.language) : invoice.taxName,
    taxMention: taxMentionOf(invoice.taxTreatment, invoice.language, seller.country),
    vatNumbers: { seller: seller.vatNumber, client: client.vatNumber },
    paymentTermDays,
    datesThatApply: dates,
    nationalVat:
      invoice.status === "draft" ? await nationalVatOf(invoice, seller.country, dates.invoiceDate, rateOf) : invoice.nationalVat,
  };
}
