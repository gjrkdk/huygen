import type { Transaction } from "@huygen/db";
import { addDays, isCalendarDate } from "../calendar-date";
import { sellerDetailsOf } from "../identity/workspace-settings";
import { rejectInvalid } from "../invalid-input";
import { clientDetailsOf } from "../tracking/client";
import type { Invoice } from "./invoice-store";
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

export async function partiesAndDatesOf(transaction: Transaction, workspaceId: string, invoice: Invoice, today: string) {
  const seller = await sellerDetailsOf(transaction, workspaceId);
  const client = await clientDetailsOf(transaction, workspaceId, invoice.client.id);
  const paymentTermDays = client.paymentTermDays ?? seller.paymentTermDays;
  return {
    seller,
    client,
    taxName: invoice.status === "draft" ? taxNameOn(seller, invoice.language) : invoice.taxName,
    taxMention: taxMentionOf(invoice.taxTreatment, invoice.language, seller.country),
    vatNumbers: { seller: seller.vatNumber, client: client.vatNumber },
    paymentTermDays,
    datesThatApply: datesThatApply(invoice, paymentTermDays, today),
  };
}
