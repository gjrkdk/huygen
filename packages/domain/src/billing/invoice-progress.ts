import type { InvoiceSend } from "./invoice-sends";
import type { InvoiceStatus } from "./invoice-store";

export const invoiceProgresses = ["draft", "finalised", "sent", "paid", "overdue"] as const;
export type InvoiceProgress = (typeof invoiceProgresses)[number];

export const progressFilters = ["open", "overdue"] as const;
export type ProgressFilter = (typeof progressFilters)[number];

interface ProgressingInvoice {
  status: InvoiceStatus;
  dueDate: string | null;
}

export function progressOf({ status, dueDate }: ProgressingInvoice, sends: readonly InvoiceSend[], paidOn: string | null, today: string): InvoiceProgress {
  if (status === "draft") return "draft";
  if (paidOn !== null) return "paid";
  if (sends.length === 0) return "finalised";
  return status === "finalised" && dueDate !== null && dueDate < today ? "overdue" : "sent";
}

export function matchesProgressFilter(filter: ProgressFilter, { status, progress }: { status: InvoiceStatus; progress: InvoiceProgress }) {
  if (filter === "overdue") return progress === "overdue";
  return status === "finalised" && (progress === "sent" || progress === "overdue");
}
